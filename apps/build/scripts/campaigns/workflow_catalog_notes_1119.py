#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""工作流详解·语义注记表(1119 立)。

被 workflow_catalog_gen_1119.py 合并进 docs/comfyui-kb/工作流详解.md。
维护口径:
- desc=功能与机制(人工写,不与结构面重复);status=在役状态;note=依赖/坑/契约。
- 结构数字(节点/链/分组/模型清单)由生成器自动提取,勿写进注记(避免双源漂移)。
- 历史沿革真源=docs/comfyui-kb/漫影工作流清单.md;本表只记「现在是什么」。
"""

CURATED_NOTES: dict[str, dict[str, str]] = {
    # ---------------------------------------------------------------- 0_分镜
    "0_分镜/分镜工作流.json": {
        "desc": "分镜产线通用模板(唯一件)。四阶段组=剧本创作与立意(含衍生资产分支)→导演规划→分镜拆解与网格规划→视频生产与剪辑成片,内嵌 9999 说明节点(恒环节锚点)。",
        "status": "在役·运行时真源",
        "note": "09-15 零实体裁定:运行时不生成逐章/逐镜文件;App 分镜管线按当前章数据克隆注入直开(storyboard-pipeline-comfy.ts STAGE_TEMPLATE_REPO_ID);单镜视频由组装器现装直开。",
    },
    # ---------------------------------------------------------------- 1_图片/Flux.3
    "1_图片/Flux.3/flux3-文生图.json": {
        "desc": "FLUX.3 klein 蒸馏 t2i 画布件(官方模板子图展开平铺改造)。int8 convrot 三件套(flux3_image_klein_sd/qwen3vl_4b/flux2-vae);PE AI 扩写组默认关(9GB PE 件不随包);蒸馏档 CFG=1。",
        "status": "停用(1101 裁定,树内保留产线不调用)",
        "note": "8GB 卡 offload 常态首图分钟级;引擎 ≥v0.41.1;出图 seed=randomize。",
    },
    "1_图片/Flux.3/flux3-图像编辑-多参考.json": {
        "desc": "FLUX.3 klein 多参考图像编辑(官方 image_edit 模板平迁移改):LoadImage→ReferenceMultiLatent 多参考装配→采样主链。",
        "status": "停用(1101)",
    },
    "1_图片/Flux.3/flux3-道劫-t2i.json": {
        "desc": "道劫十型×FLUX.3 t2i(1016 补做件):双子图=道劫提示词与 RGB 画幅+正负文本编码;显式 Windows 9B AI 扩写;FLUX 15步/CFG1。十型 RGB 已生成逐件核验。",
        "status": "停用(1101;道劫出图 1117 起默认 QwenImage2.1 域)",
    },
    # ---------------------------------------------------------------- 1_图片/MiniMax
    "1_图片/MiniMax/1_文生图/道劫-t2i.json": {
        "desc": "道劫×H3-Image 文生图(官方 t2i 模板克隆,新式子图件)。三层装配文预填(风格底座+人物海报型+主体句,真源 qi21_bases.json);现行口径=PE 英文扩写链开(1113 对拍定谳:中文直喂背景错伪,PE 链全修复);TE 纠偏 nvfp4_awq。",
        "status": "装机在役(Win)",
        "note": "宿主层雷刻碑:新式子图件 widget 生效层=根层宿主节点 wv,子图内 wv 是被连线覆盖的死副本,改参必须双层同步。1113 LoRA 废案已摘(美漫判定不合格)。",
    },
    "1_图片/MiniMax/2_图生图/道劫-i2i.json": {
        "desc": "道劫×H3-Image 图像编辑(官方编辑模板克隆 27 节点,唯一手术=TE 纠偏 nvfp4_awq)。LoadImage+`<Picture n>` 多参考+TextGenerateV2 PE 扩写+ImageCompare 前后对照;VAE 必接=参考图 latent 锚定。",
        "status": "装机在役(Win)",
    },
    "1_图片/MiniMax/5_角色设定卡/道劫-角色设定卡.json": {
        "desc": "道劫设定卡 B 线(H3-Image 版,1113 正册化):master t2i(人物海报型三层装配 1664×2496)→六路 edit 直投(侧/背转view+面部/侧头/腕/腰推近)→武器 t2i(3456×1280)/特效 t2i(2048²)→MySheetCardComposer 格式一 v1 固定底框合成 4K 整卡。",
        "status": "在役(Win)",
        "note": "分格指令/模板/seed 真源=qi21_bases.json#sheet_card;生成器 daojie_sheet_workflow_build_1113.py+契约互锁。",
    },
    "1_图片/MiniMax/官方-H3图像-文生图.json": {
        "desc": "MiniMax H3-Image 官方 t2i 模板(Comfy-Org 原样零改动):新式子图件,ResolutionSelector 出幅,默认 4MP 防低显存/原生上限 16MP,6步 Euler/simple CFG1 蒸馏无负面词。",
        "status": "官方模板(Win 在役可用;Mac 引擎 <0.45 打开即红)",
        "note": "模型四件已装 Win(int8 DiT 21G/TE 复用视频线 nvfp4/VAE/PE);引擎 ≥0.45。",
    },
    "1_图片/MiniMax/官方-H3图像-图像编辑.json": {
        "desc": "MiniMax H3-Image 官方图像编辑模板(原样零改动):MiniMaxH3ImageConditioning image_1=被编辑图+`<Picture n>` 多参考槽(至多 16 张)+TextGenerateV2 PE 扩写+ImageCompare 对照。",
        "status": "官方模板(Win 在役可用;Mac 打开即红)",
    },
    # ---------------------------------------------------------------- 1_图片/MossImage
    "1_图片/MossImage/moss-t2i.json": {
        "desc": "MOSS-Image SFT 文生图画布件(bf16 三件套+KOOK 观澜 LoRA 可旁路+SLG 跳层 22/end0.5+25步 CFG3.0 er_sde/simple)。",
        "status": "可跑(Win;moss-win-campaign-1025 役件)",
    },
    "1_图片/MossImage/moss-图像编辑.json": {
        "desc": "MOSS-Image 图像编辑(官方 TextEncodeMOSSImageEdit 链:edit_format+参考图直入+1MP·对齐16 随原图+SLG end1.0/30步 CFG4 Euler/normal);1108 补腿官方 edit LoRA rank_64。",
        "status": "可跑(Win)",
        "note": "edit LoRA 未落盘期间为弱档。",
    },
    "1_图片/MossImage/moss-t2i-dmd-4step.json": {
        "desc": "MOSS DMD 4步加速草稿线:4步蒸馏 LoRA@1.0+euler+4步+CFG1+SLG end0;>1024 用 6-8 步;观澜@0.6 发车器动态注入;30s/发≈25步线的 1/8.6。",
        "status": "可跑(Win;草稿专用)",
        "note": "1217 切官方 4 步蒸馏 LoRA v3(moss_sft_4step_chk60000_rank_64_lora_comfyui),并修掉具名槽残留的母本配方——此前界面实跑的是 25 步/cfg3/er_sde 旧值。",
    },
    "1_图片/MossImage/moss-t2i-版式.json": {
        "desc": "官方 SFT Layout 版式引导 t2i:CreateBoundingBoxes 画框+MOSSImageLayoutPrompt JSON 布局提示词+TextGenerate 提词增强默认开;三加载器映射在位 bf16 档。",
        "status": "官方吸收件·可跑(1217 补齐后 Windows 实弹 54 秒出图)",
        "note": "版式件的三个加载器是提升到子图实例上的控件,生效值看实例的 widgets_values_named;1217 前只改了列表槽所以一直跑不了、被标「缺模型」。",
    },
    "1_图片/MossImage/moss-base-t2i.json": {
        "desc": "官方 Base t2i 原样零改动参照件。",
        "status": "参照(base 底模 moss_image_base_int8_convrot 未装候令)",
    },
    "1_图片/MossImage/moss-base-t2i-版式.json": {
        "desc": "官方 Base Layout 版式件原样零改动。",
        "status": "参照(依赖同 base 底模未装)",
    },
    "1_图片/MossImage/moss-颜色深度控制.json": {
        "desc": "官方 color_depth_control:MoGe3 几何保持换角色/服装/场景(内嵌 Geometry Estimation 子图);DiT/TE/VAE 已映射 bf16。",
        "status": "官方吸收件·可跑(1217 补入控制 LoRA 与 MoGe-3 权重后 Windows 实弹 56 秒出图 832×1248)",
    },
    "1_图片/MossImage/moss-漫画一键生成器.json": {
        "desc": "炮老师「MOSS 漫画一键生成器 纯本地免费版」原样零改动。三层链:DapaoComicOptions 表单(四页签:风格题材/分镜节奏 7 档分格/对白字效/参考角色六槽)→本地导演 Qwen3.8-VL 27B GGUF(参考图全经 VLM 转文字)→MOSS 出图(50步 CFG3.5 er_sde+SLG+观澜+1280×1920)。",
        "status": "装机在役(Win;1111 装役毕,实弹多风格 3/3 过)",
        "note": "已知短板=背景道具小字错字,主体对白稳;产物恒落 apps/output。",
    },
    "1_图片/MossImage/moss-道劫-t2i.json": {
        "desc": "道劫范式×MOSS 产线画布件:MyMossDaojieBase 十四选一(moss_bases.json 派生库)→MyQi21PromptAssembly 三层装配直复用→双臂(原生50 观澜+SLG / DMD8步,ComfySwitchNode 懒选择)→白底转透明腿(MOSS 无 alpha,ColorToMask+闭运算+高斯软边)→SeedVR2 2K 尾档默认旁路。",
        "status": "可跑(Win;1108 开线,实弹四型五发)",
        "note": "MOSS=flux2-vae 纯 RGB,透明承载=型文底色句+抠图后链;提示词工程资料不入库住 docs/comfyui-kb/参考_提示词工程/。",
    },
    "1_图片/MossImage/moss-道劫-t2i-api.json": {
        "desc": "moss-道劫-t2i 默认臂直投模板,注入锚 5.text/6.text/8.seed/7.wh。",
        "status": "桥模板(侧栏滤除)",
    },
    # ---------------------------------------------------------------- 1_图片/QwenImage2.1
    "1_图片/QwenImage2.1/0_官方模板/image_qwen_image_2_1_t2i.json": {
        "desc": "官方 Qwen-Image-2.1 文生图模板(Comfy-Org 原样零改动,子图封装)。",
        "status": "官方模板(SHA256 锚防漂移)",
    },
    "1_图片/QwenImage2.1/0_官方模板/image_qwen_image_2_1_image_edit.json": {
        "desc": "官方改图/换装编辑模板(原样零改动)。",
        "status": "官方模板(SHA256 锚)",
    },
    "1_图片/QwenImage2.1/0_官方模板/image_qwen_image_2_1_background_removal.json": {
        "desc": "官方抠主体/去背景模板(原样零改动)。",
        "status": "官方模板(SHA256 锚)",
    },
    "1_图片/QwenImage2.1/1_文生图/qi21-道劫-t2i.json": {
        "desc": "道劫主线文生图(道劫默认件,1117 用户裁定)。双子图架构:提示词类型优化子图(MyQi21DaojieBase 九型选一+MyQi21PromptAssembly 三层装配+PE 改写+RGBA 官方公式)+加速子图(MyQi21SpeedSelect 五档:直出40/viggle/turbo8/混动40步+缓存等);⑤超分尾档=SeedVR2(mode=4 旁路保档,复活才用)+⑤b Gem 分块超分(1119 v2=照抄皮肤件磨皮后续组同构 11 节点/18 线:零独立加载器直吃主链 bf16,SamplerCustomAdvanced+ManualSigmas σ表,配方=restore@1.0+turbo r178+C 句+4K 帽 8.25MP)。",
        "status": "在役·道劫默认线",
        "note": "默认档=4·PrunaAI 6步(画布存值,1218 用户确认);1118 起大图超分=件内 Gem②普通细节链 10MP;σ表固化 viggle 支路;②④b 洗底·透明除渣子图;装配文真源=qi21_bases.json。",
    },
    "1_图片/QwenImage2.1/1_文生图/qwen21-t2i.json": {
        "desc": "Q2-1 通用文生图(官方 t2i 换算):bf16 三件套→ResolutionSelector 官方档位→25步 cfg1 euler/simple;PE 提示词改写组默认旁路(开启即自动扩写)+RGBA 透明开关。",
        "status": "在役",
    },
    "1_图片/QwenImage2.1/1_文生图/qwen21-daotu-rgba-t2i.json": {
        "desc": "道具透明底 RGBA 一步直出(Q2.1 VAE 原生透明,边缘模型自画零抠像):SplitImageWithAlpha 拆 RGB+MASK→SaveImageWithAlpha 存透明 PNG。替代 K2『纯白生成+rembg』两步路。",
        "status": "在役",
        "note": "道具纪律=写有什么不写没有什么(正向直陈);官方 RGBA 头尾句逐字。",
    },
    "1_图片/QwenImage2.1/1_文生图/qwen21-sanlian-t2i.json": {
        "desc": "三联多视图直出(TE-MAN 一键三视图形态设计吸收,只仿零拷):空潜 1536×512 直给(三格各 512²),三联结构模板预填(左正中侧右背+同姿势同光照+不越分界线)。",
        "status": "在役(B4 吸收件)",
        "note": "宫格=中间产物,切割后才作参考(p2_grid_cut.py --rows 1 --cols 3)。",
    },
    "1_图片/QwenImage2.1/1_文生图/qwen21-t2i-seedvr2.json": {
        "desc": "t2i+SeedVR2 放大一条龙:1024² 直出→SeedVR2 7B sharp fp8 短边 2048 出 2K 成品;放大组可整组旁路只出直出图。",
        "status": "在役",
    },
    "1_图片/QwenImage2.1/1_文生图/qwen21-titlecard-t2i.json": {
        "desc": "中文标题卡/章封面排版直出(Q2-1 中文文字排版强项):resolution=2048 原生 2K 方图;文字写法=要出的字直双引号包住+单语不混排;seed 恒 424242=同 seed 换字不换版式。",
        "status": "在役",
    },
    "1_图片/QwenImage2.1/1_文生图/qwen21-道劫-t2i-api.json": {
        "desc": "qi21-道劫-t2i 展平 API 桥模板(qwen21_bridge_template_build.py --target t2i 生成);组装器/引擎直投面。",
        "status": "桥模板(侧栏滤除)",
    },
    "1_图片/QwenImage2.1/1_文生图/t2i-无审查-超分.json": {
        "desc": "无审查版 t2i(皮肤件组合件克隆):子图④臂挂 NSFW 双 LoRA 默认旁路(7210 f23gg NSFW-Qwen2.1@1.0+7211 femaledVaginus L22-31@1.0,手动打开)+Gem②磨皮尾档;空潜默认 1024²。",
        "status": "在役(速度档存值 0·Turbo 8步)",
        "note": "1217 两槽对齐前本件两槽分叉(列表槽=用户令的现跑值,具名槽=建件旧值):引擎画布按列表槽跑,而经 flatten_canvas 具名优先的路径(桥模板/验收脚本)会按具名槽旧值跑;对齐后两槽同值,Windows 整链实弹两路出图(主图 2048²+尾档 3163²)。",
    },
    "1_图片/QwenImage2.1/1_文生图/t2i-皮肤-超分.json": {
        "desc": "皮肤修复组合件:t2i-通用骨架(④PrunaAI 6步/2048²)+尾档=Gem 怼脸件磨皮支嫁接(GemTiledUpscale 10MP 切 2MP 块→viggle-turbo@1.0+restore@0.5+ItsGem face@0.5 六步逐块重绘→Stitch keep_colors 0.76);双路输出=直采 2048²+磨皮 10MP。",
        "status": "在役",
        "note": "1118 起大图超分正典=件内 Gem②普通细节链 10MP。",
    },
    "1_图片/QwenImage2.1/1_文生图/t2i-通用.json": {
        "desc": "通用 t2i(七臂加速域件):加载器→提示词→加速子图(MyQi21SpeedSelect 档位)→④PrunaAI 臂默认 2K(LatentUpscaleBy ×2,1024²→2048²)+超分尾档组。",
        "status": "在役",
    },
    "1_图片/QwenImage2.1/2_图生图/qi21-bfs-换头.json": {
        "desc": "BFS 换头(Beauty Face Swap):双图(人物+头像)→BFS 换头 LoRA(bfs_head_v1.1)驱动 TE 指令换头;面部 identity 迁移,管脸不管身。",
        "status": "可跑(1022 入库)",
        "note": "与 VNCCS 姿势系同族不同域。",
    },
    "1_图片/QwenImage2.1/2_图生图/qi21-edit.json": {
        "desc": "官方换装编辑换算件:PE-I2I 改写组(看图改写,中文进中文出,默认直写)+双参考编码+加速子图;1101 起默认档3混动 40步+缓存。",
        "status": "在役",
    },
    "1_图片/QwenImage2.1/2_图生图/qi21-道劫-i2i.json": {
        "desc": "道劫风格图生图·生修合一(Q2-1 无传统 img2img:图输入即指令编辑零 denoise):双图预缩→BatchImages 双通道(PE 看全图/编码器吃选图)→装配子图(指令占①层:指令+型底座+美术风格底座)→双参考分线(直出臂双参考/加速臂单参考,0928 黑图修复铁则)→⑤b Gem 尾档(1119 v2 同 t2i 件 11 节点新式采样;1117 起大图超分=件内 Gem②10MP,SeedVR2 mode=4 旁路)。",
        "status": "在役·道劫默认线",
        "note": "组装用途=道劫美术风格转换;指令起草规范=docs/prompts/Qwen-Image-2.1/09-图生图指令写作规范.md。",
    },
    "1_图片/QwenImage2.1/2_图生图/qi21-道劫-img2img.json": {
        "desc": "严格经典图生图=低 denoise 重绘(同构图精修/改细节):单参考→装配三段→负面真接线→viggle LoRA(v0.3 6step r256@1.0)→KSampler 6步 dn0.6(低噪尾段起步)。",
        "status": "在役",
        "note": "与 qi21-道劫-i2i(满噪参考图编辑 dn1.0)范式分野互备;off-distribution 警示+逃生口入 Note。",
    },
    "1_图片/QwenImage2.1/2_图生图/qi21-道劫-换脸-局部重绘.json": {
        "desc": "换脸局部重绘役件(1023):脸部遮罩+透明参考处理。",
        "status": "存档",
    },
    "1_图片/QwenImage2.1/2_图生图/qwen21-multiref-edit.json": {
        "desc": "多参考拼装编辑(角色设定表/换装/多资产):三 LoadImage 预置(人物/服装/道具),prompt 以 `<imageN>` 指代与连线次序对应,上限 16 图;resolution=0 原尺寸 32 对齐;25 步官方编辑档。",
        "status": "在役",
        "note": "VAE 必接 TE(0930 实弹坑);指令英文优先。",
    },
    "1_图片/QwenImage2.1/2_图生图/qwen21-道劫-i2i-api.json": {
        "desc": "qi21-道劫-i2i 展平 API 桥模板;image_engine/qwen21.py i2i 分流运行时覆写(组装用途=道劫美术风格转换)。",
        "status": "桥模板(侧栏滤除)",
    },
    "1_图片/QwenImage2.1/2_图生图/qwen21_Gem_Face_zoom_V1.json": {
        "desc": "ItsGem 怼脸放大(GemTiledUpscale 10MP 切 2MP 块×overlap256 逐块 6步重绘→亚像素配准拼回);三支同 seed 对拍:强细节(restore@0.5)/普通细节(face_lora@1.0)/磨皮(restore0.5+face0.5,keep_colors 0.76)。",
        "status": "存档参照(1109 入库;边界=仅怼脸,半身全身易崩)",
        "note": "Note 与实参不符处以 JSON 为真源:加速 LoRA 真身=r256,存盘 out_* 前缀,LoRA 无 qwen21/ 前缀。",
    },
    "1_图片/QwenImage2.1/3_社区模板/Qwen21-Turbo-9步-全功能.json": {
        "desc": "黑鹤001 整合流(官方 Turbo checkpoint 蒸馏进权重):五件套合一画布(常规编辑/扩图/元素移除/局部重绘/单图编辑+文生图)rgthree 组开关切换;编辑 9 步/文生图 8 步防材质过强。",
        "status": "Win 专用件(turbo int8 底模+PE+GGUF+功能 LoRA×3 随批配置;Mac 可见模型未布勿开)",
    },
    "1_图片/QwenImage2.1/3_社区模板/skill姿态图放大-扩展整合.json": {
        "desc": "黑鹤001 姿态图放大整合件(本地化改造:Skill 文本手贴+comfyui_controlnet_aux 装机+VOSR2→SeedVR2 替换+云端子图本地化)。",
        "status": "社区件(本地化)",
    },
    "1_图片/QwenImage2.1/3_社区模板/全能图片编辑-官方PE.json": {
        "desc": "宏雷HyLan 官方 PE 提示词强化编辑流(原样入库,生态 100% 已装零缺件):图1-6 多图槽+提示词强化组+SEEDVR2 放大。",
        "status": "社区件(原样)",
    },
    "1_图片/QwenImage2.1/3_社区模板/全能文生图-官方PE.json": {
        "desc": "宏雷HyLan 官方 PE 文生流(原样入库零缺件):提示词强化+画幅分辨率组+SEEDVR2 放大。",
        "status": "社区件(原样)",
    },
    "1_图片/QwenImage2.1/3_社区模板/社区-VNCCS姿势-t2i.json": {
        "desc": "VNCCS 姿势 t2i(Arekejoker 源,API 格式原样拷贝):int8 三件套→40步 cfg1 euler/simple。",
        "status": "社区件(API 格式,侧栏滤除)",
    },
    "1_图片/QwenImage2.1/3_社区模板/社区-VNCCS姿势-edit.json": {
        "desc": "VNCCS 姿势 edit(API 格式原样):t2i 同骨架+LoadImage 画布→TE images.image_1 指令编辑。",
        "status": "社区件(API 格式,侧栏滤除)",
    },
    "1_图片/QwenImage2.1/3_社区模板/社区-四合一换装捏人-Goohai.json": {
        "desc": "孤海四合一素材库换装捏人(原样零改动):四库随机/上传(服装1490/姿势1674/发型1255/人像1501)→七组合布尔选模板→PE-I2I GGUF 看参考图自动写中文编辑指令→T8 三叠加速(Sage+BlockCache+Spectrum)28步 cfg1。",
        "status": "装机在役(Win;1111 装役毕)",
        "note": "固有随机性(着装遵循/脸角度/偶发 PE 截断)三源皆有,产线用须逐发目检;总账 12 发可交付 5/12、崩坏 0。",
    },
    "1_图片/QwenImage2.1/3_社区模板/社区-局部换脸天花板-Dapao.json": {
        "desc": "炮老师局部换脸(BFS 换头 LoRA 官方骨架+炮氏五层封装):DapaoFaceSwapRegion 参数面板+规则引擎(22 语义开关→中文条款)→三图参考编码→qi21_bf16+三 LoRA 链→DapaoFaceHarmonize(LAB 场差+关键点 RBF)贴回。",
        "status": "装机在役(引擎在位=夸克拷贝版;Toolbox 暂缓纳册候上游追更)",
        "note": "工作流自带「仅限自用丨不准商用」;低清小图嘴部窗 fabric 误判;换发型身份必须 true。",
    },
    "1_图片/QwenImage2.1/3_社区模板/社区-无审查直出-t2i.json": {
        "desc": "无审查直出 t2i(蓝本=Arekejoker 作者实弹件):int8 三件套→femaledVaginus LoRA(槽可换四件)→EasyCache→主段 50步 cfg2.5 er_sde dn1.0→精炼段 25步 dn0.35。",
        "status": "社区件(1109 入库)",
    },
    "1_图片/QwenImage2.1/3_社区模板/编辑生图整合-TE.json": {
        "desc": "黑鹤001 编辑生图整合件(本地化改造:TESpeed 移除/TE Enhancer→TextGenerate/TE_MAN→showAnything):图像编辑+文生双模式+八图槽。",
        "status": "社区件(本地化)",
    },
    "1_图片/QwenImage2.1/2_图生图/qi21-局部重绘.json": {
        "desc": "qi21 无风格版局部重绘(1126):手术版 qi21-edit 基座(主图+参考图+指令→提示词类型优化子图→空潜快档→加速子图)+掩膜支路(GrowMaskWithBlur 扩 12 模糊 8→SetLatentNoiseMask 限噪→ImageCompositeMasked 像素回贴);风格 LoRA 已拆除。",
        "status": "可跑(1126 入库时实弹 25.1 秒)",
        "note": "来源=自研生成器 qi21_local_inpaint_build_1126.py;件内说明标题沿用换装编辑件的写法。",
    },
    "1_图片/QwenImage2.1/3_社区模板/社区-漫画页角色重绘-paralaif.json": {
        "desc": "社区件(paralaif_xox,civitai 3012771 Manga to Illustration):漫画页→逐个检出角色→裁切→用 Qwen Image 2.1 重绘成带背景的完整插画并自然扩框。",
        "status": "标缺·不可跑(1127 标缺:全页模式旁路支路缺 segm/manga_panel.pt)",
        "note": "1124 入库时做过 PreviewAny 接线修复+6 步 v0.3 LoRA+本引擎件名。",
    },
    "1_图片/QwenImage2.1/4_姿势编辑/qi21-道劫-人物姿势.json": {
        "desc": "道劫人物姿势工作流(1108 持械挂腰根治役):MyQi21DaojieBase 选型→三层装配→FisherPoseStudio 人偶(文字摆姿)→FisherQwenFreePose(pose_json+image2 立绘)→声明句拼接→VNCCS PoseStudio V3 姿势 LoRA@1.0(1217 换件)+25步/CFG1。",
        "status": "在役",
        "note": "五轮实弹配方烙进默认值(v5 终态=手持病根治+挂腰成立);无头批量路=poseReferenceFile 文件引用;1217 换件役切 PoseStudio V3(1216 对拍:与 V1.1 同速同质),旧件留盘。",
    },
    "1_图片/QwenImage2.1/4_姿势编辑/qwen21-pose-edit.json": {
        "desc": "姿态迁移(DWPose 骨骼作第二参考):AIO_Preprocessor 自动提骨骼→存证+`<image2>` 进 TE→指令措辞控强度(无 ControlNet strength)。",
        "status": "在役",
        "note": "实弹定谳:照片类参考一把出(85%),水墨画意素材检出弱(25%);骨骼图黑底彩线=正常形态。",
    },
    "1_图片/QwenImage2.1/4_姿势编辑/官方-fisher-pose-无限姿势.json": {
        "desc": "Fisher-Pose 官方参照件(31 节点/5 Fisher 类):QwenFreePose+AnyAngleCamera/Encode 任意机位;改线两节点(底模 bf16/TE heretic)。",
        "status": "参照(姿势驱动三层:固定姿势零交互/新姿势需浏览器编辑器/纯 Python 不存在)",
        "note": "换机位分支六模型未装不可跑,警示入 Note。",
    },
    "1_图片/QwenImage2.1/4_姿势编辑/社区-VNCCS姿势-PoseStudio.json": {
        "desc": "VNCCS 姿势台(schema v3 多角色 transform JSON)×人物图→姿势迁移指令→25步 cfg1→rgthree 对比。",
        "status": "姿势台/人偶捕获器(1109 定性:经 TE 图槽做姿势迁移=无效路线;有效用途=捕获人偶喂 Fisher 件)",
        "note": "唯一改线=LoRA 路径平铺化;依赖 VNCCS_Utils 插件。",
    },
    "1_图片/QwenImage2.1/4_姿势编辑/道劫-摆姿-fisher.json": {
        "desc": "道劫摆姿产线(Fisher 官方参 1010 实证版):image1 人偶=姿势 × image2 立绘=外观,extra_prompt 四件套模板(人物归属句+人偶封禁句+色彩锚+场景句)。",
        "status": "在役",
        "note": "四件套锚配方 1010 同 seed 七发实证(缺一层出一层病)。",
    },
    "1_图片/QwenImage2.1/5_角色设定卡/qwen21-charcard-t2i.json": {
        "desc": "CharacterCardStudio 官方一键卡改造件(v3 终版=E混动加速):Turbo LoRA→LazyCache→40步;Splitter 删=raw 直出+detail-fix 删(质感差异源);修原版 clip 误接 bug。",
        "status": "在役",
        "note": "依赖 AICG3D 插件;v1/v2 两轮否决在档(8步版式遵循不足/25步 17min 偏浓)。",
    },
    "1_图片/QwenImage2.1/5_角色设定卡/道劫-角色设定卡-t2i.json": {
        "desc": "道劫设定卡 Qwen 版孪生件(1113,与 MiniMax 版同模式同底框):master t2i→六路编辑→武器/特效→MySheetCardComposer;提示词枢纽 MySheetPromptHub 单点固化(主体句+角名+背景类型唯一旋钮→13 出分)。",
        "status": "在役",
        "note": "提示词独立真源=qi21_bases#sheet_card_qwen(与 H3 块分源互斥由契约锁);模型=qi21 四件+turbo r256;批量路=daojie_sheet_b_pipeline.py --engine qwen。",
    },
    "1_图片/QwenImage2.1/5_角色设定卡/道劫-角色设定卡-i2i.json": {
        "desc": "设定卡 i2i 双件版:master=LoadImage→multiref 图生图;与 t2i 版同枢纽同底框。",
        "status": "在役",
    },
    # ---------------------------------------------------------------- 1_图片/SeeThrough
    "1_图片/SeeThrough/seethrough-basic.json": {
        "desc": "单图动漫角色层分解基础链(SIGGRAPH 2026 see-through,官方件原样):LoadImage→双模型加载(LayerDiff+Depth)→GenerateLayers→GenerateDepth→PostProcess→SavePSD;20+ 透明语义图层+深度 PSD 导出。",
        "status": "装机在役(1111 双机装机毕;Live2D 拆件前置)",
        "note": "运维规:Win 共卡=崩引擎雷(两崩两愈),日常测试=Mac;重跑恒 group_offload=true;只拆人物不拆道具。",
    },
    "1_图片/SeeThrough/seethrough-layer-editor.json": {
        "desc": "图层合成器前端形态:basic 链去 SavePSD 换 SeeThrough_PartsToLayers→ImageCompositor。",
        "status": "装机在役",
    },
    # ---------------------------------------------------------------- 1_图片/MingImage
    "1_图片/MingImage/0_官方模板/image_ming_image_01_design_t2i.json": {
        "desc": "Ming-Image-0.2-Design 官方文生图模板(ComfyUI 模板包 0.11.142 原件零改动):主模型 int8_convrot + Ling-Mini-2.0 int8 编码器 + RGBA VAE,12 步/euler/simple/CFG1,子图内带官方提示词重写开关(Qwen3.8-27B)。",
        "status": "官方模板(1229 入库;模型只装 Windows 引擎,同构产线件 ming-海报-t2i 已实弹)",
    },
    "1_图片/MingImage/0_官方模板/image_ming_image_01_design_image_edit.json": {
        "desc": "Ming-Image-0.2-Design 官方图像编辑模板(原件零改动):1–8 张参考图 + 指令,附 Ideogram JSON 转 Ming 版式描述的演示链。",
        "status": "官方模板(1229 入库;同构产线件 ming-多图参考编辑 已实弹)",
    },
    "1_图片/MingImage/1_文生图/ming-海报-t2i.json": {
        "desc": "Ming 海报 t2i(1229):官方 T2I 件为底的中文海报产线件;画幅默认 2:3·3.96MP=1664×2496,官方提示词重写默认开,末端 SaveImage 前缀 ming/haibao-t2i。",
        "status": "产线可用(1229 入库;Windows 引擎真实前端加载缺节点 0/缺模型 0;实弹 1664×2496 标题副题逐字正确,开重写 56 秒/关 31 秒;模型只装 Windows)",
        "note": "定位=中文人物海报/美宣补充件,不替换 qi21 线;透明底=提示词开头固定短语;RGBA VAE 即使不写透明短语也带半透明像素;模型爱加乱码印章,提示词须明令禁止。来源=任务档 research/build_ming_workflows.py(断言式改造)。",
    },
    "1_图片/MingImage/2_图生图/ming-多图参考编辑.json": {
        "desc": "Ming 多图参考编辑(1229):保留官方模型子图(节点/连线/参数不变),拆掉 Ideogram JSON 演示链;参考图 1=主体外观(兼底图,尺寸随它),参考图 2=姿势/动作;输出尺寸随参考图 1,超 2048² 可启用旁路的缩放节点。",
        "status": "产线可用(1229 入库;实弹 1088×1440 姿势迁移约 40–50 秒,人物身份与姿势成立;提示词不点明腿脚时会多画两条腿——同日 3 发 1 中,默认提示词写明后 2 发 2 中,出图后须核手脚)",
        "note": "提示词须「两张图分工写明」(第一张参考图是…外观参考;第二张参考图是…动作参考,只取姿势不取其人、不取其靴子),并把腿脚点名(「只有两条腿,只穿第一张图那样的鞋,不穿靴子」);笼统写「图1/图2」实测人物直接变成第二张图的人,不点明腿脚会四条腿。",
    },
    # ---------------------------------------------------------------- 1_图片/SenseNova
    "1_图片/SenseNova/0_官方模板/image_sensenova_u16_t2i.json": {
        "desc": "SenseNova-U1.6 官方文生图模板(上游原名零改动):sensenova_u1.6_8b_mot_bf16+8 步 LoRA,Qwen-Image-2.1 PE t2i 模型做文本编码。",
        "status": "官方模板(1126 入库;1218 核对件内模型引擎均已列出,未记录实弹)",
    },
    "1_图片/SenseNova/0_官方模板/image_sensenova_u16_image_edit.json": {
        "desc": "SenseNova-U1.6 官方图生图模板(上游原名零改动);Qwen-Image-2.1 PE i2i 模型做文本编码。",
        "status": "官方模板(同上)",
    },
    "1_图片/SenseNova/1_文生图/sn-道劫-t2i.json": {
        "desc": "SenseNova 道劫 t2i(1126):道劫三层装配段(qi21 三节点逐字复用:MyQi21DaojieBase→MyQi21PromptAssembly→编码器)× SenseNova-U1.6 官方采样链;Turbo Mode 开关同吃模型/步数/CFG(开=8 步 LoRA+8 步+CFG1,关=无 LoRA+50 步+CFG4)。",
        "status": "自研备选件(1126 入库;道劫默认线=QwenImage2.1 域;1218 核对模型在位)",
        "note": "来源=自研生成器 sensenova_daojie_build_1126.py;型库=qi21_bases.json 现读。",
    },
    "1_图片/SenseNova/1_文生图/sn-道劫-t2i-api.json": {
        "desc": "上件的 API 直投面。",
        "status": "API 件(随画布件同步)",
    },
    "1_图片/SenseNova/2_图生图/sn-道劫-i2i.json": {
        "desc": "SenseNova 道劫 i2i(1126):道劫装配 × SenseNova-U1.6 官方图像编辑链(参考图总量 4MP、32 倍数、画幅随参考图,条件走 SenseNovaConditioning task=image);默认用途=道劫美术风格转换,可切自由出图/道劫美术类型。",
        "status": "自研备选件(1126 入库;道劫默认线=QwenImage2.1 域;1218 核对模型在位)",
        "note": "来源同 t2i 件。",
    },
    "1_图片/SenseNova/2_图生图/sn-道劫-i2i-api.json": {
        "desc": "上件的 API 直投面。",
        "status": "API 件(随画布件同步)",
    },
    "1_图片/SenseNova/2_图生图/sn-局部重绘.json": {
        "desc": "SenseNova 局部重绘·自由模式(1126):官方编辑链+掩膜限噪(SetLatentNoiseMask)+像素回贴(ImageCompositeMasked);调研定谳 SenseNovaConditioning 的 task 枚举无原生 mask。",
        "status": "自研备选件(1126 入库时实弹 15.1 秒暖态)",
        "note": "来源=自研生成器 sn_local_inpaint_build_1126.py;输出尺寸=输入尺寸。",
    },
    "1_图片/SenseNova/2_图生图/sn-局部重绘-api.json": {
        "desc": "上件的 API 直投面。",
        "status": "API 件(随画布件同步)",
    },
    # ---------------------------------------------------------------- 1_图片/krea2
    "1_图片/krea2/1_文生图/K2-NSFW专业流-旧版0901.json": {
        "desc": "K2 NSFW 专业流旧版(0901),子图封装。",
        "status": "停用(1101 K2 域裁定)",
    },
    "1_图片/krea2/1_文生图/K2-多视图.json": {
        "desc": "K2 多视图出图:五组同构(模型加载/LoRA 尺度栈/采样/提示词链 12 带/画布)。",
        "status": "停用(1101;权重 09-23 退役外置盘备份)",
    },
    "1_图片/krea2/1_文生图/K2-宫格生图.json": {
        "desc": "K2 宫格生图(多格构图),五组同构。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/1_文生图/K2-文生图-超集.json": {
        "desc": "K2 文生图超集:LoRA 栈全家桶(尺度 44/45+画风 68-70 默认旁路;细节 67+光影 46+加速 47 激活)。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/1_文生图/K2-文生图-道劫.json": {
        "desc": "K2 道劫文生图主线(水墨国风·线描硬锁):[50] 主体句→[80] 型底座→编码→[90] LoRA 栈按型分流子图(双击=9 条真实加载线,45 实件)。",
        "status": "停用(1101;道劫默认 1117 起切 QwenImage2.1 域)",
        "note": "型配方单源=qi21_bases.json(1004 集中化令)。",
    },
    "1_图片/krea2/1_文生图/K2-文生图-道劫-二采版.json": {
        "desc": "道劫 t2i 二采实验档:单模型双采(一采出构图→像素回炉→二采 dn0.35 精修),整组旁路=退单采;母版字节不动。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/1_文生图/K2-文生图-风格参照.json": {
        "desc": "K2 文生图+风格参照图。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/1_文生图/K2-文生图.json": {
        "desc": "K2 通用文生图(Krea2 Turbo 8 步),五段流:输入提示→编码→采样→VAE 解码→保存。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/1_文生图/krea2-t2i.json": {
        "desc": "krea2 域默认文生图桥模板(UNET krea2_turbo_bf16);comfyui_bridge 默认 t2i 路由+前端静态 import。",
        "status": "桥模板(运行时硬依赖,不得移动/改名)",
    },
    "1_图片/krea2/1_文生图/krea2-nsfw-pro.json": {
        "desc": "krea2 域 NSFW 桥模板(use_lora 路由);健康门禁硬依赖。",
        "status": "桥模板(运行时硬依赖)",
    },
    "1_图片/krea2/1_文生图/t2i.json": {
        "desc": "manying_t2i 映射桥模板(前缀剥段);LocalModelStudio 显式发送。",
        "status": "桥模板(运行时硬依赖)",
    },
    "1_图片/krea2/1_文生图/t2i-fast.json": {
        "desc": "manying_t2i_fast 加速档桥模板。",
        "status": "桥模板(运行时硬依赖)",
    },
    "1_图片/krea2/1_文生图/krea2-daojie-t2i.json": {
        "desc": "原 09-14 分镜无参考图路由件(1019 转档案;分镜原生 qwen-image-2.1);死节点已摘。",
        "status": "桥模板·档案(契约测试仍锚)",
    },
    "1_图片/krea2/2_图生图/K2-NSFW专业流-图生图.json": {
        "desc": "K2 NSFW 专业流图生图版(参考图输入组)。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/2_图生图/K2-人脸精修-道劫.json": {
        "desc": "高清人脸精修(九型配方·高清人脸辅路):人物图裁脸精修 dn0.35 起步,[80]+[90] 栈联动。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/2_图生图/K2-图生图.json": {
        "desc": "K2 通用图生图(Krea2Edit 引导编辑):原始图载入→尺寸解析→风格条件→采样→Grounded Edit 出图。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/2_图生图/K2-无审查全家桶(4K放大+提示词增强).json": {
        "desc": "K2 无审查全家桶(113 节点大件):Image to prompt+Prompt enhancer 双段+ClownsharKSampler+二段 4K 放大+色彩校正;六子图嵌套。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/2_图生图/K2-表情差分-道劫.json": {
        "desc": "表情差分(九型配方·表情差分辅路):人脸变体 dn0.25 起步。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/2_图生图/K2-角色换装.json": {
        "desc": "K2 角色换装(官方 AliveAi t2i 换装 demo 本地化):[101] 服装参考图唯一输入+换装 LoRA(outfit_transfer)。",
        "status": "停用(1101;基准=docs/comfyui-kb/参考_换装工作流/)",
    },
    "1_图片/krea2/2_图生图/K2-角色设定-道劫.json": {
        "desc": "道劫设定卡 B 线母件(K2 版):模型+道劫 LoRA 栈([90] 设定板档五件+charsheet 独立恒挂)→参考图臂(1024² 一图六用)→补丁与条件→采样出图;B 线 v6+档3混动在役(1112 0a61ef25:编辑路 40步 cfg4+Fix+LazyCache+表情行×5+逐格名+版式回灌)。",
        "status": "在役·B线 v6",
        "note": "换配方→派生裁窗须重靶向;「停用」裁定不覆盖此件(B 线独立在役)。",
    },
    "1_图片/krea2/2_图生图/K2-角色设定-道劫-专家模式.json": {
        "desc": "B 线专家模式(原 8 件 LoraLoader 链原样副本,LoRA 效果不理想 09-21 退役)。",
        "status": "档案(回滚路径)",
    },
    "1_图片/krea2/2_图生图/krea2-daojie-i2i.json": {
        "desc": "道劫 i2i 桥格式备件(1019 转档案,死节点已摘)。",
        "status": "桥模板·档案(契约测试仍锚)",
    },
    "1_图片/krea2/3_改图/K2-图像编辑-整合流.json": {
        "desc": "K2 图像编辑整合流(93 节点四模式):双图编辑/单图编辑/图像扩展/局部重绘移除,组开关切换。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/3_改图/K2-无衣物-稳定.json": {
        "desc": "K2 无衣物·快(krea2edit 指令编辑·整图改形态保脸·不用涂)。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/3_改图/K2-无衣物-遮罩.json": {
        "desc": "K2 无衣物·精(双模型分割→融合+两遍重绘,涂哪改哪)。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/3_改图/K2-道劫修手.json": {
        "desc": "道劫修手件(K2 域)。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/3_改图/krea2-edit-ref.json": {
        "desc": "krea2 域有参考图编辑桥模板(_REQUIRED_TEMPLATES 之一+分镜装配+前端静态 import)。",
        "status": "桥模板(运行时硬依赖,不得移动/改名)",
    },
    "1_图片/krea2/3_改图/krea2-uncloth-instruct.json": {
        "desc": "无衣物链后备桥模板(run-uncloth.ts 引用;健康门禁硬依赖)。",
        "status": "桥模板(运行时硬依赖)",
    },
    "1_图片/krea2/4_上色/K2-画稿上色.json": {
        "desc": "K2 画稿上色(krea2edit 编辑式·破限全开)。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/4_上色/K2-画稿上色-叠底.json": {
        "desc": "画稿上色·叠底版(上色重绘×原线稿正片叠底)。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/4_上色/K2-画稿上色-测试.json": {
        "desc": "画稿上色测试件(Sam&Max 涂色书预填)。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/5_风格扩展/K2-风格扩展流（3946种）.json": {
        "desc": "K2 风格扩展流(通配符随机提示词,krea2 外卡 3k 共 2.1 万种)。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/5_风格扩展/K2-风格扩展流（图生图版）.json": {
        "desc": "风格扩展流图生图版。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/6_修复超分/K2-SeedVR2修复.json": {
        "desc": "K2 SeedVR2 图像修复(单步)。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/6_修复超分/K2-SeedVR2降噪后4K.json": {
        "desc": "K2 SeedVR2 降噪后 4K 放大。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/6_修复超分/K2-去噪精修.json": {
        "desc": "K2 去噪精修(道劫风格锁·重绘降噪档)。",
        "status": "停用(1101)",
    },
    "1_图片/krea2/1_文生图/K2-双采极清生图-高级采样版.json": {
        "desc": "社区件(黑鹤001,Krea2 收官包):Krea2 两段采样「极清」文生图,高级采样版,两路存图。",
        "status": "存档(1206 入库;用户裁定「只装工作流+节点+Skill,模型一个不装」——件内底模、文本编码器 GGUF 与 QwenTE_ImageInfer 节点引擎未装属预期)",
    },
    "1_图片/krea2/1_文生图/K2-全方位美学-四段链.json": {
        "desc": "社区件(Aiden_0,BV1UsGK6YEvg)本地化改造:Krea2 四段链——Raw 8 步出草稿(破限 LoRA,cfg 1.5 带负向)→ Turbo latent×1.5 二采 6 步(开关 true=人物组/false=场景组两组风格 LoRA)→ FLUX.2 Klein 9B True V3 洗真实质感 4 步(参考 latent,做动漫可旁路)→ SeedVR2 7B 官方三节点放大;提示词反推的系统词存注记,不走 llama_cpp 节点。",
        "status": "Windows 在役(0102 实弹三发:人物组三段 111 秒、整链放大成图 4064×2304、场景组整链 125 秒);Mac 无 Krea2 权重不可跑;App 侧栏随下次打包可见",
        "note": "GLOWk2 LoRA 已装(0102 下午补齐),加载节点 [230] 按作者默认旁路,要发光效果取消旁路(0.35 起、≤0.5);SeedVR2 在 ComfyUI 0.46 走专用加载器(SEEDVR2_DIT/VAE 类型),通用 UNETLoader/VAELoader 读不到;生成器 campaigns/krea2_aiden_chain_build_0102.py 从作者原件(docs/comfyui-kb/krea2-Aiden-全方位美学-2026-08/)重放,改语义面只改生成器再重放+布局整治。",
    },
    "1_图片/krea2/3_改图/K2-图像编辑-V2.json": {
        "desc": "社区件(黑鹤001):Krea2 图像编辑 V2——Identity Edit(人物相关)与 General Edit(功能用)两个 LoRA 按用途择一或同挂,带 SeedVR2 超分尾档。",
        "status": "存档(同上:编辑 LoRA v2、底模、SeedVR2 7B 与其 VAE 未装)",
    },
    "1_图片/krea2/3_改图/K2-局部重绘修复.json": {
        "desc": "社区件(黑鹤001):Krea2 局部重绘/局部修复/元素移除三功能——遮罩自动识别或手涂,提示词手写或反推。",
        "status": "存档(同上:Krea2AnyPaint 四个节点、anypaint LoRA、WeViT VL 模型未装)",
    },
    "1_图片/krea2/3_改图/K2-自动遮罩抠图.json": {
        "desc": "社区件(黑鹤001):WeVisOneDetect 按目标词分割→遮罩预览/反选→带 alpha 抠图存图。",
        "status": "存档(同上:wevisone_vl_2b 模型未装)",
    },
    # ---------------------------------------------------------------- 2_视频
    "2_视频/H3视频/1_漫影自研/单镜.json": {
        "desc": "H3 视频正典主线(1119 由旧名三采-单镜件改名而来,见漫影工作流清单 1119 笔)。七组全链:输入→加载模型→一采(H3 底模 Cobijada+pika LoRA·8步·960×544,r2v 多参考/i2v 首帧双模式三 Seam 懒选择)→二采(TaoMate LoRA 3步·1440×832,默认终档)→三采(ReCaVSR 主线·2880×1664)→四采修脸组(5000 段·远景/高清双档·默认旁路)→终档组 p-final。四输出口 p1-preview/p2-final/p3-recavsr/p-final。",
        "status": "在役·正典",
        "note": "Note103 运行法则:发车拆链+POST /free;分辨率阶梯按输入图 AR 推导;四采开关=#1065(默认 False=旁路);5012 画布宽高=5011 追踪器出口联线禁手填。",
    },
    "2_视频/H3视频/1_漫影自研/一镜到底-分段.json": {
        "desc": "一镜到底·分段(multiseg,>15s 域闭环):六组=加载模型→一采正典臂(turbo+lcm+sol-attn+ChunkFFN2+kitchen+σshift[6,3] 外接,enable_cache=False)→一采分段(pika 8步)→一采直出→二采精修(TaoMate 3步·1440×832)→三采超分(ReCaVSR scale2)。36 节点 A 方案;交叉=记录项正典(硬底 36,cap40)。",
        "status": "在役",
        "note": "两步法口径:整图含段 B=引擎崩禁;41 节点 6 组出厂实弹全过;2×10s 超限域闭环。",
    },
    "2_视频/H3视频/1_漫影自研/导演台.json": {
        "desc": "导演台(1114 真复刻终态·新形态一条链):4 loader(UNET/TE/视频VAE/音频VAE)→导演台节点[MyDirectorConsole]→CreateVideo→SaveVideo。多镜/阶段三勾选(勾啥跑啥:p1-draft 草片/p2-final 重采样/p3-recavsr 文件化交接 2K)+章草片/章终片 ffmpeg 外拼。",
        "status": "在役(tag v0.0.5)",
        "note": "执行链=节点内 director_executor.py 直调引擎在册节点类,配方 DIRECTOR_RECIPE 焊死(母本 66 节点接线逐位同源);断点续跑=检查点 glob 跳过。",
    },
    "2_视频/H3视频/2_固定线/社区-480P生成-SolAttn加速-480P直出.json": {
        "desc": "固定线·480P 直出(社区件收编):SolAttn 加速单段 480P。",
        "status": "固定线在役",
        "note": "1218 起配置=fl2va int8 底模+核心 CLIPLoader(nvfp4)+lightx2v fl2v 4 步 turbo LoRA v1.3(用户令升级,看过同种子对拍后裁定留用;v1.2 原件留库);Windows 引擎按存盘形态实弹 38 秒出片。",
    },
    "2_视频/H3视频/2_固定线/社区-480P生成-960P精修-SolAttn加速-960P直出.json": {
        "desc": "固定线·960P 精修直出:480P 生成+H3 Latent Upscaler 二段精修到 960P。",
        "status": "固定线在役",
        "note": "配置同 480P 直出件(v1.3 LoRA);1218 实弹 171 秒出片(1376×768)。MinimaxH3LatentUpscaler3D 设备存 cuda(Mac 引擎上跑要改回 mps)。",
    },
    "2_视频/H3视频/3_超分后处理/relayvsr-超分-2x.json": {
        "desc": "RelayVSR 2× 超分主力(1106 裁定·官方 Streaming 形态 3 节点):LoadVideo→RelayVSRModelLoader→RelayVSRUpscaleStreaming,视频文件直进直出整片不落张量,音轨 AAC 直拷;offload 恒开。",
        "status": "在役·超分主力",
        "note": "1.09-1.17s/帧(RTX PRO 4000);崩脸对拍胜 SeedVR2(无重绘漂移)。",
    },
    "2_视频/H3视频/3_超分后处理/seedvr2-超分-1080p.json": {
        "desc": "SeedVR2 7B 1080p 档(原产线标准档,1106 起降备用修复系=崩脸救援)。",
        "status": "备用",
    },
    "2_视频/H3视频/3_超分后处理/seedvr2-超分-4x.json": {
        "desc": "SeedVR2 4x 档(1028 横评质量王 W1:sharp fp8+swap36+offload,短边 1408→2432×1408)。",
        "status": "备用",
    },
    "2_视频/H3视频/3_超分后处理/社区-视频文件直接超分-SeedVR2.json": {
        "desc": "视频文件直接超分(社区件收编):LoadVideo→SeedVR2 三件;tiled 512/160 实战值。",
        "status": "在役(参数参照源)",
    },
    "2_视频/H3视频/4_模板/H3-文生视频-480p.json": {
        "desc": "官方 H3 文生视频 480p 模板(recipes 登记锚定)。",
        "status": "官方模板(unverified)",
    },
    "2_视频/H3视频/4_模板/H3-首尾帧运镜版.json": {
        "desc": "官方 H3 首尾帧运镜版模板。",
        "status": "官方模板(unverified)",
    },
    "2_视频/H3视频/4_模板/官方本地-I2V-480P.json": {
        "desc": "官方 I2V 480P(子图封装;Pika H3 Flex 官方模板族,六-NFE ManualSigmas 采样契约)。",
        "status": "官方模板·已可跑(1217 按存盘形态实弹 190 秒出片)",
        "note": "存盘的 CLIPLoaderGGUF 在 Windows 引擎上两种文本编码器都加载不了,1217 用户裁定换核心 CLIPLoader(nvfp4);官方首帧资产不在引擎 input,实弹用现成图代跑。",
    },
    "2_视频/H3视频/4_模板/官方本地-R2V-480P-需解冻ref2va.json": {
        "desc": "官方 R2V 480P 参考图生视频(子图封装)。",
        "status": "官方模板·已可跑(1218 实弹 210 秒出片)",
        "note": "ref2va 底模 int8 于 1218 入库;存盘的 bf16 版在 24G 卡上加载到约 65% 即致引擎重启,已改走同族 int8;文本编码器同 I2V/T2V 换核心 CLIPLoader。",
    },
    "2_视频/H3视频/4_模板/官方本地-T2V-480P.json": {
        "desc": "官方 T2V 480P(子图封装)。",
        "status": "官方模板·已可跑(1217 按存盘形态实弹 180 秒出片)",
        "note": "同 I2V:1217 用户裁定由 CLIPLoaderGGUF 换核心 CLIPLoader(nvfp4)。",
    },
    "2_视频/H3视频/5_云端API/官方API-T2V-480P.json": {
        "desc": "H3 云端 API T2V 480P(官方 API 面模板)。",
        "status": "参照(云端 API)",
    },
    "2_视频/H3视频/5_云端API/官方API-R2V-480P.json": {
        "desc": "H3 云端 API R2V 480P。",
        "status": "参照(云端 API)",
    },
    "2_视频/H3视频/5_云端API/官方API-FLF2V-480P.json": {
        "desc": "H3 云端 API 首尾帧 480P。",
        "status": "参照(云端 API)",
    },
    "2_视频/H3视频/6_视频重制/viggle-remake-edit.json": {
        "desc": "Viggle 视频重制·编辑:源视频+编辑指令→内容改、运镜/时序/音轨保;RemakeConditioning/KeyframeUntil/Noise 三节点组;底座走现役 Cobijada hybrid。",
        "status": "装机在役(1112 v3 可见替换实证闭环)",
        "note": "勿以包内 UI 默认名 fl2va_bf16 直投;243 帧墙。",
    },
    "2_视频/H3视频/6_视频重制/viggle-remake-edit-single-ref.json": {
        "desc": "Viggle 重制·单参考编辑变体。",
        "status": "装机在役",
    },
    "2_视频/H3视频/6_视频重制/viggle-remake-swap.json": {
        "desc": "Viggle 重制·换主体:swap LoRA 驱动主体替换。",
        "status": "装机在役",
    },
    "2_视频/H3视频/7_测试/AIMixer-t2v.json": {
        "desc": "AIMixer 官方示例·文生音视频(11 节点基础单段);导演台 v1 母本参照。",
        "status": "参照件(1113 入库)",
    },
    "2_视频/H3视频/7_测试/AIMixer-r2v.json": {
        "desc": "AIMixer 示例·参考生视频(11 节点,我方产线同模式)。",
        "status": "参照件·可跑(1218 实弹 220 秒出片)",
    },
    "2_视频/H3视频/7_测试/AIMixer-external-groups-i2v.json": {
        "desc": "AIMixer 示例·程序化正门 i2v(22 节点,外置组装配)。",
        "status": "参照件",
    },
    "2_视频/H3视频/7_测试/AIMixer-二采-加速.json": {
        "desc": "AIMixer 示例·Refine 二采+加速档(21 节点):首采 fl2va int8+8 步 LoRA 出片,二采 ref2va int8+4 步 LoRA 经 MiniMaxH3DirectorRefine 精修并做 3D latent 上采样。",
        "status": "参照件·可跑(1218 整链实弹 1780 秒通过,精修片 1952×1088)",
        "note": "二采底模原写 w4a8_mixed(上游未发布),1218 按 AIMixer 插件 README 推荐改 ref2va int8。",
    },
    "2_视频/H3视频/7_测试/TESSERA-超分-1080p.json": {
        "desc": "TESSERA 精修超分独立件(1110 入库,1112 三采纯净化役迁入 7_测试):整株移植三采-单镜 TESSERA 旁路组;参数=api_formal_v4 定谳(×1.5 lanczos/σ1,0.7,0.4,0/er_sde/taomate@0.7/sol-attn τ1.5/CRF12);LoadVideo 吃任意片,零外部依赖零出线。",
        "status": "在役(质量档精修;盘面住 7_测试,清单 3_超分后处理行滞留旧位)",
    },
    "2_视频/H3视频/6_视频重制/fasth3-单镜视频-i2v.json": {
        "desc": "FastH3 单镜 I2V(首帧锚定;1027 主线双件之一)。",
        "status": "在位停用(1105 裁定;1218 底模 fastvideo_fasth3_8step_v2 int8 补入库后按存盘形态实弹 40 秒出片,停用状态不变)",
        "note": "首帧图片节点出厂为旁路(与文生件同图,组装器按镜激活);不激活就跑只吃缓存,不算验证。",
    },
    "2_视频/H3视频/6_视频重制/fasth3-单镜视频-t2v.json": {
        "desc": "FastH3 单镜 T2V(纯文生基础版)。",
        "status": "在位停用(同上;1218 实弹 40 秒出片)",
    },
    "2_视频/H3视频/7_测试/fasth3-二采超分-2x.json": {
        "desc": "FastH3 二采超分 2x(1028 横评质量王 W6:LBH 3D latent 上采样+8步 dn0.45 浅二采+零值音轨包裹)。",
        "status": "在位停用(1105;底模 1218 已补入库,本件未实弹)",
    },
    "2_视频/H3视频/6_视频重制/pika-单镜视频-fl2v.json": {
        "desc": "Pika fl2v 单镜(1101 主线件,1105 被三段链吸收;Cobijada 化活体标本)。",
        "status": "档案(历史主线)",
        "note": "1218 核对:件内引用的模型引擎均已列出;本件未重新实弹。",
    },
    "2_视频/H3视频/6_视频重制/pika-单镜视频-ref2v.json": {
        "desc": "Pika ref2v 单镜(1101 入库,分镜产线 r2v 族母体;被三段链吸收)。",
        "status": "档案(历史主线)",
        "note": "同上:模型在位,未重新实弹。",
    },
    "2_视频/H3视频/7_测试/一采探顶-RelayVSR-2K.json": {
        "desc": "一采探顶测试件(1117):三采-单镜剥 TaoMate 二采段,一采 VAEDecode 直连 RelayVSR 内置臂;ResolutionSelector 阶梯入口。阶梯实测 1440/1600/1792/1920 四档全过,一采 1440×832→RelayVSR X2→2880×1664 成片。",
        "status": "测试件(结论已入档)",
    },
    "2_视频/H3视频/7_测试/三采-单镜-RelayVSR-1110.json": {
        "desc": "三采-单镜 1110 版(阶梯 960×544→1440×832→RelayVSR 1920×1080;100 节点含 TESSERA 质量档)。",
        "status": "档案(1111 换防 ReCaVSR 退役)",
    },
    "2_视频/H3视频/7_测试/三采-单镜-RelayVSR.json": {
        "desc": "RelayVSR 内置臂对拍变体件(1117 役;74 节点,对拍败于 ReCaVSR 终裁主线不动)。",
        "status": "档案(已测备选)",
    },
    "2_视频/H3视频/7_测试/三采-单镜-修脸.json": {
        "desc": "融合修脸件(1119 役毕:正典 87 深拷贝+嫁接 10 新节点 5101-5110):SAM3 链(sam3.1_multiplex+CLIP face+VideoTrack+TrackToMask)吃 5011.crops,mask 双用=清洗支路+原始 mask 直连;DifferentialDiffusion 串 5014;VOSR2 尾档。双臂对拍胜(+113.6% 脸区清晰度);4K 验活过(ch002 3840×2220)。",
        "status": "测试(1119 实弹三验毕,候转正)",
        "note": "生成器=h3_face_refine_fusion_1118.py;契约 test_three_stage 件册锚同步。",
    },
    "2_视频/H3视频/7_测试/三采-单镜-小脸修复.json": {
        "desc": "小脸修复克隆件(1117):正典+四采组 5001-5024(FaceRefine 链:LoadVideo 吃 p3→TrackCrop YOLO 追踪→InjectLatent→AudioLock→PerFrameDenoise→Stitch→p4);裸 Cobijada+turbo 迷你链=引擎缓存命中。",
        "status": "测试(第二章镜16 四段实弹 PASS)",
    },
    "2_视频/H3视频/7_测试/官方本地-PikaFlex-T2V.json": {
        "desc": "PikaFlex T2V UI 母本(官方模板子图封装)。",
        "status": "档案·已可跑(1217 实弹 17 秒出片;pika 双主力线亲生母本)",
    },
    "2_视频/H3视频/7_测试/官方本地-PikaFlex-FL2VA首尾帧.json": {
        "desc": "PikaFlex FL2VA 首尾帧 UI 母本。",
        "status": "档案·已可跑(1217 实弹 263 秒出片)",
    },
    "2_视频/H3视频/7_测试/官方本地-PikaFlex-REF2VA参考图.json": {
        "desc": "PikaFlex REF2VA 参考图 UI 母本(平铺形)。",
        "status": "档案·已可跑(1218 实弹 271 秒出片)",
    },
    "2_视频/H3视频/7_测试/官方本地-PikaFlex-T2V-加速双叠.json": {
        "desc": "PikaFlex T2V 加速双叠 API 变体(EasyCache τ0.2/0.15-0.95+ModelAttentionBackend kitchen INT8;-11.79% 热对热)。",
        "status": "档案(API 格式,侧栏滤除)",
    },
    "2_视频/H3视频/7_测试/官方本地-PikaFlex-FL2VA首尾帧-加速双叠.json": {
        "desc": "PikaFlex FL2VA 加速双叠 API 变体。",
        "status": "档案(API 格式)",
    },
    "2_视频/H3视频/7_测试/官方本地-PikaFlex-REF2VA参考图-加速双叠.json": {
        "desc": "PikaFlex REF2VA 加速双叠 API 变体。",
        "status": "档案(API 格式)",
    },
    "2_视频/H3视频/7_测试/换人-单链四节点-1208-api.json": {
        "desc": "上件的 API 平铺件=1208 第 3 轮实际投单图(原样);直投 /prompt 用,不进侧栏。",
        "status": "测试(API 件;1208 第 3 轮投单原件)",
    },
    "2_视频/H3视频/7_测试/换人-单链四节点-1208.json": {
        "desc": "CSR 换人实测配置画布件(1208 第 3 轮,换脸成立):Cobijada int8 底模+h3_character_swap_v1.5@1.0(身份适配)+pika_h3_flex_turbo_8step_hd_ref2va@1.0;只换人物保留原场景、自动模板、保留源音轨;736×416 / 5.2 秒 / 8 步 er_sde/normal,Win 单卡约 4 分 08 秒。",
        "status": "测试(1208 实弹:换脸成立,属近似替换非像素级;是否转正候用户裁定)",
        "note": "1209 由真实 ComfyUI 前端按名回填生成,盘上件重新加载后导出的执行图与 -api 件四节点逐字段全等。两份输入(csr_s19_src.mp4 / csr_char_dinglan_portrait.png)是试跑时的 ASCII 别名副本,已清出引擎 input,留存于 Win 引擎 output/AICG3D-CSR/CSR-test-evidence-20261208.zip,复跑须先放回或改指自己的素材。已见缺陷:段内发型漂移、身份相似度受参考图角度限制。试跑记录见 AICG3D-CSR试跑-1208.md。",
    },
    "2_视频/H3视频/7_测试/社区-CSR-人物场景替换-单链四节点-api.json": {
        "desc": "上件的 API 平铺件(原厂原样),直投 /prompt 用,不进侧栏。",
        "status": "测试件(API 件)",
    },
    "2_视频/H3视频/7_测试/社区-CSR-人物场景替换-单链四节点.json": {
        "desc": "AICG3D CSR(视频内换人/换景)原厂单链 UI 件(1208 入库,原样零改动):①模型与 LoRA→②素材载入(参考视频+参考图,分段)→③提示词·参考绑定·生成设置→④采样合成与输出,四节点 H3_ONEWIRE 单线直连;换人/换景/两者三种模式,可保留源音轨。",
        "status": "测试件(1208 Win 三轮实弹;见 AICG3D-CSR试跑-1208.md)",
        "note": "依赖插件 comfyui-AICG3D-CSR(JGRFW,MIT;已登记 engine-sync/策展清单,Mac/Win 两台引擎均已装)。件内模型名是作者自备件,本机缺件属预期;要用请换成本机件名,或直接用 换人-单链四节点-1208。同作者另有 ComfyUI-CharacterCardStudio(AICG3D_ 下划线节点),与本件无关。",
    },
    "2_视频/H3视频/7_测试/社区-Easy-一键多模式-480P.json": {
        "desc": "Easy-Use 一键多模式 480P(实验件)。",
        "status": "存档≠在役",
    },
    "2_视频/H3视频/7_测试/社区-Easy-两段精修-480P.json": {
        "desc": "Easy-Use 两段精修(一段动作构图+二段低重绘强度精修)。",
        "status": "存档≠在役·可跑(1218 实弹 160 秒出片,544×800 → 832×1248)",
        "note": "Easy 节点控件 1218 由插件 1.0.9 版中文档位改为现装 1.4.1 版规范键名;加载器与二采底模改同族 int8(作者示例写的 w4a8_mixed 上游未发布),采样设置未动。",
    },
    "2_视频/H3视频/7_测试/社区-H3三采6步lora完美版.json": {
        "desc": "班长三采 6步 lora 件(夸克留档;BanZhang 生态插件公开渠道无货=永不可装)。",
        "status": "存档(精髓已吸收进自研单镜)",
    },
    "2_视频/H3视频/7_测试/社区-H3终极三采v2版.json": {
        "desc": "班长终极三采 v2(同上永不可装)。",
        "status": "存档",
    },
    "2_视频/H3视频/7_测试/社区-H3小脸修复-SAM.json": {
        "desc": "南风 H3-FaceRefine SAM 版(作者 example 原样归档:Impact Pack FaceDetailer 视频化——H3FaceTrackCrop(YOLO+InsightFace)→H3InjectVideoLatent→H3PerFrameDenoise(按脸尺寸缩放 dn)→H3FaceStitch 亚像素贴回);1118 排障毕全链 success,卡点=修脸步表情口型漂移。",
        "status": "参照件(嫁接面=SAM3 遮罩双用+差分扩散)",
        "note": "作者环境=GGUF 装载器+lightx2v 4step,我方引擎不装属预期。",
    },
    "2_视频/H3视频/7_测试/社区-H3小脸修复-矩形.json": {
        "desc": "南风 H3-FaceRefine 矩形版(30 节点,同 SAM 版机制)。",
        "status": "参照件",
    },
    "2_视频/H3视频/7_测试/社区-TTS-语音生成-480P.json": {
        "desc": "TTS 语音生成模板:LoadImage→「MiniMax-H3 TTS」子图(H3 底模+fl2v 4 步 turbo LoRA@0.75)→SpeechLengthCalculator→SaveAudioAdvanced,出音频。",
        "status": "存档(按存盘形态仍不可跑:子图内 CLIPLoaderGGUF 在 Windows 引擎加载不了)",
        "note": "fl2va int8 底模与 LoRA 已在库;1218 子图内 LoRA 随社区-480P 族升 v1.3,未实弹。",
    },
    "2_视频/H3视频/7_测试/社区-480P生成-潜空间放大到960P.json": {
        "desc": "480P 潜空间放大到 960P(被 2_固定线 960P 精修取代)。",
        "status": "存档·可跑(1218 实弹 135 秒出片 1376×768;LoRA v1.3)",
    },
    "2_视频/H3视频/7_测试/社区-480P生成-960P精修-SolAttn加速-SeedVR2超分2K.json": {
        "desc": "固定线同款+旧 SeedVR2 尾档(超分主力 1106 已转 RelayVSR)。",
        "status": "存档·可跑(1218 实弹 651 秒出片 1934×1080;LoRA v1.3)",
    },
    "2_视频/H3视频/7_测试/社区-FreeVideo-All-in-One-N卡专用.json": {
        "desc": "FreeVideo All-in-One(N 卡备档件;模型 46.9G 住 Windows 尝鲜机)。",
        "status": "存档",
    },
    "2_视频/H3视频/7_测试/一镜到底-分段-pi-H3.json": {
        "desc": "一镜到底-分段的 pi-H3 版测试件(1114 用户裁定「都过三采」):分段生成→二采 TaoMate 精修(1440×832)→三采 ReCaVSR 超分(3840×2220 终档),另挂 pi-H3 DWD 4 步适配器节点(#9102)。",
        "status": "测试件(盘面住 7_测试;在役正典=1_漫影自研/一镜到底-分段.json)",
        "note": "件内运行法则:整图一发含段 B=引擎崩禁,须两步法或 API 两发拆链。",
    },
    "2_视频/H3视频/7_测试/单镜-pi-H3.json": {
        "desc": "单镜主线的 pi-H3 版存档件:正典七组全链+pi-H3 DWD 4 步适配器节点(#9102)。",
        "status": "存档·勿用于出片(件内横幅自述;正典=1_漫影自研/单镜.json)",
    },
    "2_视频/H3视频/7_测试/单镜-tela.json": {
        "desc": "单镜主线的 Tela 试验件(1213 Tela 接入试验):一采+二采用 Tela、三采 ReCaVSR 原样接,20 节点;存盘前缀留有取证目录名。",
        "status": "存档·试验件(Tela 节点包装只在 Windows 引擎,未入册未打包;同工对拍段A 569.3s/段B 108.8s,存档≠转正)",
    },
    "2_视频/H3视频/7_测试/单镜-成人向.json": {
        "desc": "单镜主线的成人向变体存档件(挂 HMNSFW-Extreme-Realism LoRA)。",
        "status": "存档·勿用于出片(件内横幅自述;正典=1_漫影自研/单镜.json)",
    },
    "2_视频/H3视频/7_测试/单镜-提示词扩写-参考图.json": {
        "desc": "单镜主线+图内提示词扩写段(Gemma4 PE)的变体件,参考图模式;扩写段的说明见件内「提示词扩写·使用说明」。",
        "status": "测试件(盘面住 7_测试;未记录实弹)",
    },
    "2_视频/H3视频/7_测试/单镜-提示词扩写-首尾帧.json": {
        "desc": "上件的首尾帧模式。",
        "status": "测试件(盘面住 7_测试;未记录实弹)",
    },
    "2_视频/H3视频/7_测试/官方本地-pi-H3-DWD-首测.json": {
        "desc": "官方 pi-H3 FL2VA 首尾帧生视频(带音轨)模板的本地首测件:fl2va int8 底模+nvfp4 文本编码器+pi-H3 2/4 步 DWD 适配器。",
        "status": "已可跑(1217 实弹 60 秒出片)",
        "note": "件内 your_h3_lora.safetensors 只挂在旁路节点,活跃路径不依赖它。",
    },
    "2_视频/H3视频/7_测试/导演台-pi-H3.json": {
        "desc": "导演台 pi-H3 版测试件(21 节点):四 loader→导演台节点→CreateVideo→SaveVideo 一条链,多镜/阶段勾选与配方在节点面板内;带 pi-H3 快道(4 步 DWD,默认开)。",
        "status": "测试件(盘面住 7_测试;在役正典=1_漫影自研/导演台.json)",
    },
    "2_视频/H3视频/7_测试/社区-Tela-首帧出片.json": {
        "desc": "社区 Tela 首帧出片件(1214 接入试验:作者 MieTela 首帧示例为底、只改输入,12 节点)。",
        "status": "存档·试验件(1214 实弹 1440×832/226 帧出片 792 秒;存档≠转正,并入产线候裁)",
    },
    "2_视频/H3视频/8_数字人/数字人-音频驱动.json": {
        "desc": "数字人·音频驱动口型(1111 萝卜嫁接画布件):三段展开(LoadAudio→TrimAudioDuration 切片→ref_audios 参考音频口+MiniMaxH3NativeAudioLock 锁音 latent 双通道)+22 帧桥(MotionContextSaveLatent→ContextLatentTaperNoise→MotionContext 合入下段)+逐段 SaveVideo;σ=官方 6-NFE 七值 euler_ancestral。",
        "status": "在役(嫁接我方 Cobijada+pika flex ref2va 栈,52G 零下载)",
    },
    "2_视频/H3视频/8_数字人/无限时长-循环拼接.json": {
        "desc": "无限时长·循环拼接:自产音轨 VAEDecodeAudio+AudioConcat 跨段接力+SaveAudio 收口+MotionContextTrim 动态剪桥;循环数=自动算;JS 模语义网格 4s→90f。",
        "status": "在役(1111 实弹 PASS:双缝连续/亮度平滑)",
    },
    "2_视频/H3视频/8_数字人/340-H3数字人V6-萝卜原件.json": {
        "desc": "萝卜 340 集原件归档(B站 BV13BWu6rEjR;原样零改动):音频驱动口型 RB 系自研节点(RB_Code/RB_SaveImages 等)。",
        "status": "档案(RB 节点引擎未装,画布直开缺件属预期;机制已解构嫁接)",
    },
    "2_视频/H3视频/8_数字人/340-H3无限时长V6-萝卜原件.json": {
        "desc": "萝卜无限时长 V6 原件归档(同上;循环数=int((音乐帧-段帧-24)/(段帧-22))+1)。",
        "status": "档案",
    },
    # ---------------------------------------------------------------- 3_声音
    "3_声音/Drama3/drama3-配音-文生语音.json": {
        "desc": "Drama-3 TTS 文生语音起步件(官方 workflow_basic 骨架+Loader 改 w4a8):T8DramaLoader(expert_cache/RAM 放置)+Generate+Decode+SaveAudio。",
        "status": "装机在役(Win;1111 实弹五发全 PASS)",
        "note": "V3 节点 API 投单:io 带 default 但无 optional=True 的字段全部 required 必须显式传。",
    },
    "3_声音/Drama3/drama3-配音-多角色场景.json": {
        "desc": "Drama-3 多角色场景件:script 逐行「角色: 台词」+characters 音色描述+scene 场景描述+generation_mode 四档(together/per_line/per_line_context/per_speaker);一段文本 16 说话人=漫剧配音线正身。",
        "status": "装机在役(Win)",
    },
    "3_声音/Yue2/yue2-整曲-官方版.json": {
        "desc": "YuE2 整曲生成官方版(人声+伴奏完整曲)。",
        "status": "在役",
    },
    "3_声音/Yue2/yue2-bgm-纯音乐-lora版.json": {
        "desc": "BGM 纯音乐构图(YuE2+instrumental LoRA):歌词槽五标签逐行 [intro][verse][chorus][bridge][outro];style/lyrics 单源两节点同源。",
        "status": "在役",
    },
    "3_声音/Yue2/yue2-bgm-纯音乐-lora版-api.json": {
        "desc": "BGM 面板 repo 源桥模板(yue2_bgm_api_export.py 导出)。",
        "status": "桥模板(工作台 BGM 面板)",
    },
    "3_声音/Yue2/yue2-出谱-abc版.json": {
        "desc": "ABC 单独出谱(YuE2GenerateABC 只出谱不出音频);配 -api 为 BGM 面板「先出谱」源。",
        "status": "在役",
    },
    "3_声音/Yue2/yue2-出谱-abc版-api.json": {
        "desc": "出谱桥模板。",
        "status": "桥模板",
    },
    "3_声音/Yue2/yue2-翻唱-记谱版.json": {
        "desc": "翻唱·记谱重渲:LoadAudio 参考曲→SheetSage2AudioToABC(mode=melody)→YuE2GenerateMusic 保旋律重渲新风格;mode 配对铁律入 Note。",
        "status": "在役",
    },
    "3_声音/Yue2/yue2-翻唱-记谱版-api.json": {
        "desc": "翻唱桥模板(参考曲经 /comfy/execute images 注入)。",
        "status": "桥模板",
    },
}
