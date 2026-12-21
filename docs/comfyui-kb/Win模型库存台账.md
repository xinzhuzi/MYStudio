# Win 模型库存台账

最后核账:2026-12-17
扫描快照日:2026-12-17(ssh + Python 标准库只读遍历,按目录联接去重;上一版为 2026-11-26 winremote MCP 实盘全树扫描)

> **2026-12-08 增量补记**:CSR 试跑新放入 `loras/h3_character_swap_v1.5.safetensors`(155,110,792 B, SHA256 `8f2c3c3eba161df8d0c6099598b4730f641f5ce01e04cd16d2427cff8a35218f`，与作者仓库 SHA256SUMS 相符)。本次只核该文件及其哈希，不代表重新扫描全库；下次全量核账时再更新快照日期与总量。

> **2026-12-16 增量补记**:①全库核对(193 件 / 395.7 GiB;99 个权重件全部现算 SHA256 与上游比对:50 件哈希同上游、1 件同字节、48 件上游无对应文件),证据与脚本在本机 `~/.zcode/mystudio-local/win-model-audit-1216/`(不入库)。②新入 5 件 LoRA,逐件 SHA256 复核、旧件原位不动:`loras/moss_sft_4step_chk60000_rank_64_lora_comfyui.safetensors`(594,633,680 B,MOSS-SFT-Distill-4stepv3)、`loras/VNCCS_QI2_PoseStudioV3.safetensors`(159,436,400 B,v3.0)、`loras/HMNSFW_V4_minimax-h3.safetensors`(596,449,856 B,V4)、`loras/Krea2-NSFW/Verite_realism.safetensors`(457,111,960 B,Krea 2 NSFW V5)、`loras/Krea2-NSFW/MysticXXX_KREA2_v4.safetensors`(228,587,656 B,v4.0);合计 2,036,219,552 B ≈ 1.90 GiB。③在役工作流已切引用(役 `12-16-lora-update-switch-refs`):`MossImage/moss-t2i-dmd-4step.json` → 4步蒸馏 v3(同役修掉该件具名槽残留的母本配方)、`QwenImage2.1/4_姿势编辑/qi21-道劫-人物姿势.json` → PoseStudio V3;Krea2 两件与 HMNSFW V4 只入库、未接工作流。④未下:Civitai 登录墙当时挡住 3 件(asianMix Q2.1 v4 / MOSS imagefinish sft / asianMix Krea2 v6),1217 其中 2 件经镜像入库、见下条。本次未重扫全库,总量待下次全量核账更新。

> **2026-12-17 增量补记**:Civitai 登录墙挡住的 3 件里,2 件经公开镜像按 SHA256 对上后入库(下载恒在 Windows 本机;旧件原位不动):`loras/Krea2-画风/hina_Krea2Turbo_asianMix_v6.0-R4.safetensors`(234,716,440 B,SHA256 `e7cab053ac469f0cce5b6be1fe758b7d8be023dc94254f28710518455590551e`;Civitai 2746042「v6.0 - R4」;镜像=作者 Hugging Face 仓 `hinablue/1125-Krea2Turbo-Asian-Utopian`)、`loras/hina_QwenImage2.1_asianMix_v4.0-R4.safetensors`(268,494,144 B,SHA256 `a28de7f305d2e62db376c5e8157a28143191444a3b58aaa580b59135b4102e47`;Civitai 1905553「v4.0 - R4 - Q2.1」;镜像=ModelScope `bozoyan/Qwen-Hina-asianMix`)。两件均只入库、未接工作流(Krea2 与无审查文生图线的在役件仍指旧版,切换须先对拍)。仍缺 1 件:`imagefinish-sft-epoch0150-step000150.safetensors`(9,372,144 B,SHA256 `f07fe895c110e33df8002039588d47ee412f2646cce273b89b5aff5b4925b35c`;Civitai 3011866),Hugging Face 与 ModelScope 均无同哈希镜像,候用户提供 Civitai 令牌。1216–1217 累计新入 7 件 LoRA,合计 2,539,430,136 B ≈ 2.36 GiB。装机侧:Windows 装机包(`D:\MYStudio`)内上条③的两份在役工作流已热覆盖为新版(原 CRLF 旧件备份在 `E:\IP\tmp\wf-hotfix-1217\backup\`);Mac 装机包已于 1217 01:05 经标准打包链覆盖安装更新(`app.asar` SHA256 `47749123f221c1709232f4a32984879e7d5270841bb83b9329c240b7fc7a28d9`,装机冒烟与启动验证通过,包内上述两份在役工作流为新版),两机装机 App 的工作流库至此一致。首轮打包(1217 00:24)装机冒烟 3 项红、曾装回原版,成因与处置:设置页标题改名后冒烟逐字预期未同步(`adf5a1077` 已同步)、系统临时目录堆积(顶层 7,335 条)致进项目慢于冒烟首屏 1.5 秒窗口(给打包链指专用空临时目录后转绿)。

> **2026-12-17 增量补记(Mac 模型清出役,03:32)**:用户令「Mac 上不留大模型、都迁到 Windows」。Mac 应用数据家 `comfyui/models` 逐文件清点 136 件(84.6 GB),与引擎家逐个对 SHA256/大小后,Windows 缺的 22 件经 `E:\IP\tmp` 中转移入引擎家既有目录(逐件 SHA256 与 Mac 原件一致,未覆盖任何已有文件;新建 `segformer_b3_clothes` 一个族目录):`checkpoints/yue2_3b_bf16.safetensors`(7,799,983,228 B)、`audio_encoders/sheetsage2_bf16.safetensors`(1,386,868,122 B)、`loras/ar_lora_inst_v3abc_comfyui.safetensors`(212,891,736 B)三件是 YuE2 BGM 线的权重,此前引擎家没有(工作流 `yue2-整曲-官方版` / `yue2-bgm-纯音乐-lora版` / `yue2-翻唱-记谱版` 引用它们);LoRA 十二件(六件被工作流或脚本引用、六件仓库零引用;合计 2,092,684,589 B ≈ 1.95 GiB):`bfs_head_v1.1_qwen_2.1`(与既有 `loras/Qwen-功能2.1/Qwen21-换头bfs_head_v1.1_qwen_2.1.safetensors` 逐字节相同,按工作流引用的文件名保留一份)、`bfs_head_v1.1_alternative_qwen_2.1`、`bfs_head_v1_qwen_2.1`、`qwen-image-2.1-outfit-swap`、`qwen-image-2.1-consistency`、`Inklingv2-qwen21_c1-st6000`,以及仓库零引用的六件 `next_scene_step2500`、`angles_v2_full_qwen21_multiple_angles_v2_qwen21_multiple_angles_v2_000001500`、`xianxia_gufeng_meixue`、`songmeixue-style-v1-0928_c1-st6000`、`Nick_2anime_QwenImage2.1`、`Qwen-Image-2.1-Hanfu-Style-lora-st5000`;另有 `segformer_b3_clothes/` 五件、`frame_interpolation/rife_v4.26.safetensors`、`ultralytics/bbox/face_yolov8n_v2.pt`(三处合计 217,950,966 B)。22 件合计 11,710,378,641 B ≈ 10.91 GiB。引擎已列出 YuE2 底模、sheetsage2 与各 LoRA;`RIFE VFI`、`UltralyticsDetectorProvider` 两个下拉清单里没见到对应两件(引擎给这两族扫描的目录不是应用数据家,未深究)。没迁的:PE 文本编码器 bf16 版(引擎家在用 int8_convrot 版,放进去可能改变现行解析)与 Mac 独有的一份 `NSFW Qwen Lora`(同名同大小、哈希不同),两件留在外接盘备份 `/Volumes/郑冰津/MA/删除件备份-1217-mac-bigmodels/`。与引擎家逐字节相同的 20 件(42.98 GiB)直接从 Mac 删除。外接盘备份对拍通过后(97 件 35.78 GiB 另 14 个随行小文件,逐件 SHA256 二次读盘复核,不一致 0),Mac 上已移除 58 件(上述 20 件、已迁的 22 件、只留备份的 2 件、随行小文件 14 件;共 71.6 GiB,可用空间 124.0 → 195.5 GiB);Mac 上 `TTS/` 一组(73 件 7.20 GiB,Apple 专用,Windows 跑不了)暂留,等用户确认后再清。
>
> **04:01 补记(第二个存放点)**:Mac 应用数据家里还有内层 ComfyUI 树 `comfyui/ComfyUI/`(它的 `models` 与各节点的 `ckpts`)一处,起初的 84.6 GB 没把它算进去。清点 156 件 14.63 GiB:31 件 10.79 GiB 与引擎内层树同路径的文件逐件 SHA256 相同(SeeThrough 整套 `models/SeeThrough/seethroughv0.0.2_layerdiff3d/`、`latent_upscale_models/minimax_h3_latent_upscaler_3d_bf16.safetensors`、`insightface/models/buffalo_l/1k3d68.onnx`、controlnet_aux 的 body_pose / hand_pose / facenet 等);Windows 缺的 31 件 3.82 GiB 已迁入引擎,逐件 SHA256 一致、未覆盖已有文件——按原路径进内层树的有 `custom_nodes/comfyui_controlnet_aux/ckpts/` 下 Depth-Anything-V2 Large / Small、DWPose 三件(`dw-ll_ucoco_384_bs5.torchscript.pt`、`yolox_l.torchscript.pt`、`yzd-v/DWPose/yolox_l.onnx`)、DensePose 两件(`latest_net_G`、`res101`)、HED、MLSD、Scribble 两件(`sk_model`、`sk_model2`)及其缓存簿记,`models/segformer_b2_clothes/onnx/model.onnx`,以及 `models/upscale_models/4x-UltraSharp.pth`;进模型家既有分类目录的有 `loras/QuadView_krea2_v1.safetensors`(914,160,176 B,Krea2 角色设定双件之一)与 `loras/cine1p_c1-st4000.safetensors`(83,943,896 B);另在内层 `models/ultralytics/bbox/` 补放一份 `face_yolov8n_v2.pt`(与模型家那份相同,工作流清单写明该节点只认内层目录)。两件下载簿记(`body_pose_model.pth.metadata`、`facenet.pth.metadata`)引擎家已有内容不同的同名件,未覆盖。引擎已列出两个 LoRA 与 4x-UltraSharp。ComfyUI 自带的 39 个文件(各分类的 `put_*_here` 占位、`models/configs/*.yaml`、`hand_yolov8n.pt`、Fisher-Pose 的许可说明)不是模型,原样未动。Mac 侧移除 117 件 14.6 GiB,迁走的 31 件与 55 个随行小文件在外接盘同一备份夹的 `comfyui-ComfyUI-tree/` 下(对拍不一致 0)。本次未重扫全库,总账数字待下次全量核账更新。

> **2026-12-17 增量补记(18:10,Moss 颜色深度控制件补件)**:用户令「剩下的你也继续做完」后新入 2 件(下载恒在 Windows 本机,经 ModelScope 镜像 `Comfy-Org/MOSS-Image`、`Comfy-Org/MoGe`,下载后与落位后各核一次 SHA256;旧件原位不动):`loras/moss_image_color_depth_control.safetensors`(313,063,368 B,SHA256 `e5c0c3efd05e4269207a39de6005798f14c90c6687c89c54eaffe4b76c43a763`;MOSS 图像颜色/深度控制 LoRA,工作流 `MossImage/moss-颜色深度控制.json` 引用)、`geometry_estimation/moge_3_vitg_fp16.safetensors`(2,501,605,198 B,SHA256 `a587e42936ae7080b419df4c047b0f0b075d3492418f76ce81fb0779925a1fe6`;MoGe-3 几何估计,同一工作流的 `LoadMoGeModel` 引用)。两件合计 2,814,668,566 B ≈ 2.62 GiB。同日 18:34 把 Civitai 本站独有的最后一件也取到并入库:`loras/imagefinish-sft-epoch0150-step000150.safetensors`(9,372,144 B,SHA256 `f07fe895c110e33df8002039588d47ee412f2646cce273b89b5aff5b4925b35c`;Civitai 3011866「Moss Imagefinish tweaker」版本 3428931;仓库里没有工作流引用它,只入库)——Civitai 的登录会话只在 Mac 常用 Chrome 里,这一件例外地在 Mac 侧经浏览器下载(用户本人登录的会话,未用令牌、未绕登录墙),核过大小与 SHA256 后传 Windows、落位后二次复核,引擎已列出。至此 1216 核对役列出的 Civitai 缺件 3 件全部补齐;1216–1217 累计新入 9 件 LoRA(2,861,865,648 B ≈ 2.67 GiB)另 1 件几何估计模型。`geometry_estimation` 是引擎核心登记的模型目录分类,本台账各分类表此前没有这一族(盘上只有占位文件),下次全量核账时补表。同日查出并修掉一处会让「权重在位、引擎看不见」的缺口:应用自写的 `ComfyUI/extra_model_paths.yaml` 只映射了 19 个分类,引擎 `folder_paths.py` 登记的有 27 个,`background_removal、classifiers、detection、diffusers、frame_interpolation、geometry_estimation、latent_upscale_models、model_patches、optical_flow、vae_approx` 十个受管目录此前没映射(09-08、09-20、10-02、12-17 四次「权重就位、提交被拒」同一成因);已改为跟着引擎源码走(`fd4de6a9e`),Windows 装机位已换新文件、映射文件经应用自己的写入函数重生成(19→29 行,旧件备份在 `E:\IP\tmp\wf-slots-fix-1217\backup-engine-manager\`),引擎重启后 `LoadMoGeModel` 清单由空变为列出该件,颜色深度控制模板实弹出图(832×1248,56 秒),模板标注改为已可跑(`63af8fc8e`),Windows 装机包内该件已热覆盖(旧件备份在 `E:\IP\tmp\wf-slots-fix-1217\backup-moss-1217b\`,装机工作流库 187/187 与仓库一致)。本次未重扫全库,总账数字待下次全量核账更新。

> **2026-12-17 增量补记(深夜,官方 H3 模板所缺 LoRA 补齐)**:用户令「继续做完」后,把 1123 D11 标「缺模型」的官方本地 I2V/T2V-480P 模板所缺的那件补入(下载在 Windows 本机,经 hf-mirror 取 `lightx2v/Minimax-h3-Turbo`,下载后与落位后各核一次 SHA256,旧件原位不动):`loras/minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors`(1,956,193,000 B,SHA256 `2339acdf19bfe123f46b971ea35d367a84adb85de43627e1eceafa5a5b2b111e`);落位后引擎已列出。**实弹复核**:官方本地-T2V-480P 按存盘形态(`CLIPLoaderGGUF`)两种文本编码器都加载不了(GGUF 文件 tekken 词表为空;nvfp4 权重走 GGUF 载入报矩阵形状错),故按存盘形态仍不可跑;把该节点换为核心 `CLIPLoader`(同 nvfp4)后 T2V 180 秒、I2V 190 秒出片(I2V 的官方首帧资产 `transparent_rgb_gaming_mouse.png` 不在引擎 input 目录,实弹用引擎现成图代跑)。用户 1217 裁定「换 CLIPLoader」后两件已换成核心加载器,按存盘形态实弹各 180 秒,横幅改「已可跑」。同日另验:`官方本地-PikaFlex-T2V`(17 秒)、`官方本地-PikaFlex-FL2VA首尾帧`(263 秒)、`官方本地-pi-H3-DWD-首测`(60 秒;其唯一缺件 `your_h3_lora.safetensors` 只挂在旁路节点)均已实弹可跑,横幅改「已可跑」;`官方本地-PikaFlex-REF2VA参考图`、`社区-480P` 族、`fasth3` 两件、AIMixer 两件、三采两件核对后仍缺底模/节点类,横幅保留。本次未重扫全库,总账数字待下次全量核账更新。

> **2026-12-18 增量补记(ref2va 一族补件)**:用户令「官方 R2V 一族要补」后新入 4 件(下载在 Windows 本机经 hf-mirror,下载后与落位后各核一次 SHA256,旧件原位不动):`diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors`(20,970,379,616 B,SHA256 `9255f52b6677845ad238f20dfaafa94727053694127ab7f255c048f0f9365779`)、`diffusion_models/minimax_h3_ref2va_pruned_bf16.safetensors`(40,225,724,176 B,SHA256 `37c0da793e20ca735272ec2be655f08a2e10f97a3ec8fdfb40f5b39a736ed6fe`)、`loras/minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors`(1,956,193,000 B,SHA256 `5b9ab5ade15d0775676d01a907268a69a1468dc6033b3b0d3ded5502f3ebb84c`)、`loras/minimax_h3_fl2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors`(1,956,192,992 B,SHA256 `c396a9a06f58399e9df9754b18299818d84a2ddd371724ba48fe4a41221437dc`);四件合计 65,108,489,784 B ≈ 60.63 GiB。引擎已列出。**实弹与处置**:PikaFlex-REF2VA 271 秒、AIMixer-r2v 220 秒成功;官方本地-R2V 先用存盘 bf16 版——加载到约 65% 时引擎重启(无 Python traceback、Windows 应用事件日志无记录,按 24G 卡装不下 37.5 GiB 处理),改用同族 int8 后 210 秒成功,故该模板底模改为 int8 并把原委写进横幅;AIMixer-二采-加速 的 `minimax_h3_ref2va_pruned_w4a8_mixed` 上游未发布(Comfy-Org 仓只有 pruned_w6a8),仍缺。同日另修 flatten_canvas 两处展平缺陷(动态下拉 20376fc3e、自定义控件类型 9d89ec6b7),AIMixer-r2v 因此从「投递即拒」转为可跑。另:AIMixer 插件 README 推荐表用的是 ref2va/fl2va 的 int8 而非 w4a8,`AIMixer-二采-加速` 的底模已按推荐换成 int8 并实弹整链 1780 秒(首采 + refine 1952×1088)通过,`w4a8_mixed` 上游未发布一事不再挡这条。本次未重扫全库,总账数字待下次全量核账更新。

> **2026-12-18 增量补记(社区-480P 族与 fasth3 补件)**:用户令「1 补」后新入 2 件(下载在 Windows 本机经 hf-mirror,下载后与落位后各核一次 SHA256,旧件原位不动):`diffusion_models/fastvideo_fasth3_8step_v2_pruned_int8_convrot.safetensors`(22,128,378,696 B,SHA256 `0922785978dc9bfe1adf27d8b291b0ca763f9f165f882e6cb297c72fbb6deda8`;FastVideo/FastVideo-FastH3-Comfy 官方仓,同仓另有 bf16 版 44,079,246,824 B,24G 卡不取)、`loras/minimax_h3_fl2v_turbo_4step_v1.2_768p_comfyui_bf16.safetensors`(1,956,193,000 B,SHA256 `c8168ebc17bbacc4296103dda2fec1ba85b24392fa08cf2bfbcef0cff0dc3cc8`;lightx2v/Minimax-h3-Turbo,社区-480P 四件原写之件;盘上两处模型家均无副本)。两件合计 24,084,571,696 B ≈ 22.42 GiB,引擎已列出。**上游现况**:lightx2v 仓 fl2v 4 步 turbo 现有 v0.1 / v1.0 / v1.1 / v1.2 / v1.3(均 768p),8 步有 v1.0 / v1.1 / v1.2;本库按工作流原写取 v1.2,**v1.3 未取、未对拍,不擅自升版**。**实弹**(Windows 引擎,中性替身提示词,七件全部出片):社区-480P 480P 直出 40 秒、960P 精修直出 152 秒、潜空间放大 129 秒、SeedVR2 超分 2K 633 秒(1934×1080)、社区-Easy 两段精修 160 秒(首采 544×800 → 二采 832×1248)、fasth3 文生 40 秒、fasth3 图生 40 秒(首帧节点激活后;不激活时与文生件同图,只吃缓存)。处置要点:①四件社区-480P 横幅里的 Model Links 本就写的是 fl2va int8 + nvfp4 文本编码器(由官方模板改出),存盘里的 bf16 底模与 GGUF 加载器是后来在 Mac 上换上的,已改回;②其中三件的 `MinimaxH3LatentUpscaler3D` 与 SeedVR2 两个加载节点设备值存的是 mps,Windows 引擎只认 cuda / cuda:0,已按在役 H3 视频件的做法改为 cuda(Mac 引擎上跑需改回);③社区-Easy 一件按插件 1.0.9 版的中文档位存盘,现装 1.4.1 版的控件取值已换键名,已写成规范键名(即现版前端加载后回写的形式;对位依据=插件前端 `OPTION_ALIASES` 别名表);该件二采底模原写 bf16、作者示例写的是上游未发布的 `…fl2va_pruned_w4a8_mixed`,已改同族 int8,采样设置未动。本次未重扫全库,总账数字待下次全量核账更新。

> **2026-12-18 增量补记(社区-480P 族 LoRA 升 v1.3)**:用户令「更新 1.3」后新入 1 件(下载在 Windows 本机经 hf-mirror,27 秒下完,下载后与落位后各核一次 SHA256;v1.2 原件留库,未删未覆盖):`loras/minimax_h3_fl2v_turbo_4step_v1.3_768p_comfyui_bf16.safetensors`(1,956,193,000 B,SHA256 `70103fd0d80a947ed4e7fe6f88915863d54ef22c5cab03bd5d2fd649385ffe1e`;lightx2v/Minimax-h3-Turbo,上游 2026-10-20 发布),引擎已列出。**引用切换**:仓库 `社区-480P` 四件的 LoRA 节点两槽同改,TTS 测试件子图内节点同改。**换前同种子对拍**(480P 直出件,只差 LoRA 文件名;两条提示词 × 种子 20261218 / 7):八发全部出片,规格一致(608×352 / 124 帧 / 24fps / 带音轨),两版热态同为 30–36 秒;两版都跟住提示词,肉眼差别是 v1.3 画面偏柔、雾感重,v1.2 细节更锐;用户同日看过对照表后裁定留用 v1.3,对照表在本机 `apps/output/automation/lora-ab-h3v13-1218/`(不入库)。**换后按存盘形态实弹四件全部出片**:480P 直出 38 秒、潜空间放大 135 秒、960P 精修直出 171 秒、SeedVR2 超分 2K 651 秒(1934×1080)。官方模板族仍用其官方配套的 v1.0 / 8 步件,未动。本次未重扫全库,总账数字待下次全量核账更新。

> **2026-12-22 增量补记(扩写 9B 模型重装,05:42–06:02)**:用户令「扩写用的 9B 模型装到 Windows」。动手前实查:D 节两件已不在盘(`D:\AIModes\HauhauCS\` 文件夹不存在;C、D、E 三盘全深度与 F 盘八层内按名搜索、各盘回收站均无;LM Studio 库里只剩自带的向量模型——**何时、为何没的没查到记录**),按原来源重下并在 Windows 本机经 `lms import` 入库(下载在 Windows 本机直连 huggingface.co,aria2c 16 连接约 70 秒;公开仓库,不需要令牌;下载后与落位后各核一次字节数与 SHA256,均与仓库 LFS 公布值一致):来源 `HauhauCS/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive`(修订 `0a41c68809d3`)的 `Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf`(5,627,044,224 B,SHA256 `2ca636d9e81d3d23ca9b60c234fe185d30ec082eeba69ce770fdb0c76559a4f5`)与 `mmproj-Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-BF16.gguf`(921,704,448 B,SHA256 `05f662501f8bd45607b079723a3e238a4e888fd085a10a53f4057a0e250f6934`)。**落位变了**:现在在 `D:\AIModes\HauhauCS\Qwen3.5-9B-Uncensored-HauhauCS-Aggressive\`(本版 `lms import` 按「作者/仓库」建子文件夹;原先是直放在 `HauhauCS\` 下)。入库后 `lms ls` 标识仍是 `qwen3.5-9b-uncensored-hauhaucs-aggressive`(9B / Q4_K_M / 6.55 GB / 含视觉投影,与扩写节点 `_NINE_B_ID` 一致)。**实弹**:产线装载命令(`--gpu max --parallel 1 -c 32768`)6.9 秒装载、`loaded_ctx=32768`;Mac 经 `192.168.1.5:1234` 用产线标识发扩写请求三发全 HTTP 200(显卡装载 2.3 s、1.5 s,纯内存装载 12.6 s),正文切题、格式正确;验完已卸载、停服务并收掉服务主体,Windows 恢复到动手前(进程 0、1234 无监听)。**库里另外三个对话模型(`qwen/qwen3-vl-4b`、`qwen3.8-27b-uncensored-hauhaucs-aggressive-mtp`、`qwen3-vl-30b-a3b-instruct`)同样不在库——用户 1222 裁定这三个不装回(产线只靠 9B,全仓库无任何在役工作流、节点或 App 功能点名它们);日后要用须用户重新下令**。工艺与坑记在 [LMStudio-Windows远程排查.md](LMStudio-Windows远程排查.md) 第〇节。本次只动这一套,未重扫全库。

> **范围**:Windows 生产机(zbj@192.168.1.5,原 192.168.0.101,i7-14700KF / RTX PRO 4000 24G)上全部已下载模型权重。
> **两处模型家**:
> ① 引擎家 `E:\IP\漫影工作室\comfyui\models\`(ComfyUI 引擎用,约 398 GB,2026-12-17);
> ② LM Studio `D:\AIModes\`(GGUF 文本模型,1222 起 LM Studio 名下约 6.5 GB——只剩当日重装的 9B,其余对话模型此前已不在盘;同夹 `models\` 下的 `.basalt` 件属另一本地引擎,不归 LM Studio)——**注意 `C:\Users\ZBJ\.lmstudio\models` 为空壳,LM Studio 实际模型目录指到 D:\AIModes,找模型别找错层**。
> **关联文档**:[LoRA库存台账.md](LoRA库存台账.md)(Mac 侧 LoRA 引用计数台账)、[分镜H3视频产线.md](分镜H3视频产线.md) §三(Win 24G 结构性事实)、[LMStudio-Windows远程排查.md](LMStudio-Windows远程排查.md)。
> **口径**:本台账只盘点不裁决;删除/清理一律候用户逐项勾选后另轮执行(同 LoRA 台账两步制)。

## 一、无审查 / 破限 / NSFW 重点区

### A. 去审查文本编码器(Heretic 系,4 件 ≈ 39.6 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `Qwen3-VL-32B-Ultra-Heretic-H3-L0-49-Q4_K_M.gguf` | 14,240.5 | H3 视频线破限 TE(Ultra Heretic,0–49 层去审查,Q4_K_M) |
| `Qwen3-VL-32B-Ultra-Heretic-H3-L0-49-mmproj-f16.gguf` | 1,141.4 | 上件配套视觉投影(f16) |
| `qwen3-vl-4b-heretic.safetensors` | 8,464.5 | 4B 破限 TE(K2 时代遗留) |
| `qwen3vl_8b_bf16_heretic.safetensors` | 16,722.0 | Q2-1 图片线破限 TE(pottokao Heretic;**30+ 工作流引用,在役勿删**,Mac 台账有档) |

### B. 无审查 DiT 底模(1 件 ≈ 19.5 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `Cobijada_H3_Hybrid_Uncensored_pruned_hybrid_int8_convrot_pruned.safetensors` | 19,998.9 | H3 无审查混合底模(int8_convrot 本地转换版;带 .ok 校验标记) |

### C. NSFW LoRA(12 件 ≈ 4.1 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `HMNSFW-Extreme-Realism.safetensors` | 592.2 | 写实向极端档 |
| `HMNSFW_V4_minimax-h3.safetensors` | 568.8 | HMNSFW V4(1216 入库;未接工作流) |
| `Krea2-NSFW/KREA 2 Mystic XXX v3.safetensors` | 218.0 | K2 破限双件之一(Mac 台账 #17,引用 18) |
| `Krea2-NSFW/Krea 2 NSFW V4.safetensors` | 435.9 | K2 破限(Mac 台账 #19,全库零引用) |
| `Krea2-NSFW/Krea 2 pussy.safetensors` | 218.0 | K2 破限双件之二(Mac 台账 #18) |
| `Krea2-NSFW/MysticXXX_KREA2_v4.safetensors` | 218.0 | Mystic XXX v4.0(1216 入库;未接工作流) |
| `Krea2-NSFW/Verite_realism.safetensors` | 435.9 | Krea 2 NSFW V5(1216 入库;未接工作流) |
| `NSFW Qwen Lora.safetensors` | 152.1 | Qwen 域通用 |
| `nsfw-posture-v3.safetensors` | 80.1 | 姿势向 |
| `qwen2_1-femaledVaginus-nsfw-v1.3-fine.safetensors` | 608.1 | Q2.1 域 fine 版 |
| `qwen2_1-femaledVaginus-nsfw-v1_3-fine_L22-31.safetensors` | 608.1 | 同上分层版(L22-31) |
| `thesealpacas-nsfw-v2.safetensors` | 76.1 | 与 elusarcas 件显示同大小,1216 SHA256 不同,非同源 |

### D. LM Studio 无审查 LLM(1 套 ≈ 6.2 GB,在 `D:\AIModes\HauhauCS\Qwen3.5-9B-Uncensored-HauhauCS-Aggressive\`;1222 重装)

| 件 | 大小 | 说明 |
|---|---|---|
| `Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf` | 5,366 MB(5,627,044,224 B) | 9B 无审查文本模型,Aggressive 破限档;LM Studio 标识 `qwen3.5-9b-uncensored-hauhaucs-aggressive` |
| `mmproj-Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-BF16.gguf` | 879 MB(921,704,448 B) | 配套视觉投影 |

## 二、产线模型全量(引擎家 models/,按类别)

> 2026-12-17 全量重扫:遍历到 236 条路径。`audio`、`sfx` 下的 `models--facebook--musicgen-small` 是指向 `TTS/` 同名实体的目录联接(各 18 件、各 5.4 GB),只在 TTS 表计一次;ComfyUI 自动生成的空占位文件 `put_*_here` 25 个与下载完成标记 `*.ok` 15 个不列入下表。去重后 **160 件、398.0 GB**(其中权重类文件 115 件;其余为模型配置、分词器与代码)。


### diffusion_models(14 行,205.1 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `Cobijada_H3_Hybrid_Uncensored_pruned_hybrid_int8_convrot_pruned.safetensors` | 19,998.9 | H3 无审查混合底模(int8_convrot 本地转换版;带 .ok 校验标记) |
| `Krea2/krea2_turbo_int8_convrot.safetensors` | 12,867.6 | K2 turbo(线已退役,件在库) |
| `Qwen/qwen_image_2.1_turbo_int8_convrot.safetensors` | 6,920.6 | Q2-1 turbo |
| `drama3-line-head.safetensors` | 0.0 | Drama3 行头——现仅 8,464 字节(11-26 时为 0 字节;仍近空壳,启用 Drama3 线前须先补,见 §三) |
| `drama3-t8-w4a8.safetensors` | 23,463.8 | Drama3 TTS 线底模 |
| `drama3-text-head.safetensors` | 985.5 | Drama3 文本头 |
| `fastvideo_fasth3_8step_v2_pruned_int8_convrot.safetensors` | 21,113.3 | FastVideo FastH3 8 步蒸馏底模(int8;fasth3-单镜视频 i2v/t2v 用;1218 入库,该线在位停用) |
| `minimax_h3_fl2va_pruned_int8_convrot.safetensors` | 19,998.9 | H3 视频主底模 |
| `minimax_h3_image_pruned_int8_convrot.safetensors` | 20,007.4 | H3-Image 33B |
| `minimax_h3_ref2va_pruned_int8_convrot.safetensors` | 19,998.4 | H3 参考生视频 REF2VA 底模(int8;AIMixer-r2v、官方 PikaFlex-REF2VA 用;1218 入库) |
| `minimax_h3_ref2va_pruned_bf16.safetensors` | 38,362.3 | H3 REF2VA 底模 bf16 37.5 GiB(1218 入库;**本机 24G 卡上加载到约 65% 时引擎重启,未投入产线**;官方本地-R2V 模板已改走 int8) |
| `moss_image_sft_bf16.safetensors` | 9,693.8 | MOSS 图片 SFT |
| `qwen_image_2.1_bf16.safetensors` | 13,571.1 | Q2-1 图片底模(满血) |
| `qwen_image_2.1_int8_convrot.safetensors` | 6,920.6 | Q2-1 int8 生产版 |

### text_encoders(13 行,131.5 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `Qwen3-VL-32B-Ultra-Heretic-H3-L0-49-Q4_K_M.gguf` | 14,240.5 | H3 视频线破限 TE(Ultra Heretic,0–49 层去审查,Q4_K_M) |
| `Qwen3-VL-32B-Ultra-Heretic-H3-L0-49-mmproj-f16.gguf` | 1,141.4 | 上件配套视觉投影(f16) |
| `gemma4_12b_h3_pe_fp8_scaled.safetensors` | 12,405.5 | Gemma4 PE 提示词扩写器权重 FP8(12-07 H3 提示词扩写役;在役单镜件默认开) |
| `qwen3-vl-4b-heretic.safetensors` | 8,464.5 | 4B 破限 TE(K2 时代遗留) |
| `qwen3.5_9b_bf16.safetensors` | 18,411.9 | Q3.5 9B 满血 |
| `qwen3.5_9b_int8_convrot.safetensors` | 9,296.5 | Q3.5 9B int8 |
| `qwen3.5_9b_qwen_image_2.1_pe_i2i.int8_convrot.safetensors` | 9,032.3 | PE-I2I |
| `qwen3.5_9b_qwen_image_2.1_pe_t2i.int8_convrot.safetensors` | 9,032.3 | PE-T2I 提示词增强 |
| `qwen3.5_9b_w4a8_gptq.safetensors` | 7,003.4 | Q3.5 9B W4A8 |
| `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` | 14,960.4 | H3 官方 TE(量化本) |
| `qwen3vl_4b_fp8_scaled.safetensors` | 4,999.6 | Q3VL 4B fp8 |
| `qwen3vl_8b_bf16_heretic.safetensors` | 16,722.0 | Q2-1 图片线破限 TE(pottokao Heretic;**30+ 工作流引用,在役勿删**,Mac 台账有档) |
| `qwen3vl_8b_int8_convrot.safetensors` | 8,917.6 | Q3VL 8B int8(正常审查版) |

### checkpoints(2 行,34.3 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `sam3.1_multiplex_fp16.safetensors` | 1,664.7 | SAM 3.1 multiplex |
| `sensenova_u1.6_8b_mot_bf16.safetensors` | 33,441.4 | SenseNova U1.6 bf16(11-27 用户裁定为主用档,int8 版已清) |

### controlnet(3 行,14.1 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `Qwen-Image-2.1-Fun-Controlnet-Union-ComfyUI.json` | 0.0 | 上件的配套配置(非权重) |
| `Qwen-Image-2.1-Fun-Controlnet-Union-ComfyUI.safetensors` | 7,201.2 | Q2.1 Fun ControlNet Union(ComfyUI 版) |
| `Qwen-Image-2.1-Fun-Controlnet-Union.safetensors` | 7,201.2 | Q2.1 Fun ControlNet Union(原版) |

### vae(9 行,12.4 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `drama3-codec.safetensors` | 1,493.1 | Drama3 编解码 |
| `flux2-vae.safetensors` | 320.6 | FLUX.2 |
| `minimax_h3_audio_vae_fp32.safetensors` | 577.2 | H3 音频 VAE |
| `minimax_h3_image_vae_fp16.safetensors` | 1,114.4 | H3-Image VAE |
| `minimax_h3_video_vae_fp16.safetensors` | 4,966.6 | H3 视频 VAE |
| `minimax_h3_video_vae_int8_convrot.safetensors` | 2,680.8 | H3 视频 VAE int8 |
| `qwen_image_2.1_vae_bf16.safetensors` | 644.2 | Q2.1 VAE |
| `qwen_image_vae.safetensors` | 242.0 | Q2(gen-1)VAE |
| `texture_fix_vae_for_qwen_image_2.1_bf16.safetensors` | 644.2 | 修质感 VAE(_reference-chain 现役,MPS/CPU+fp32 口径见 qi21-vae-cpu-fp32.md) |

### loras(61 行,50.4 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `HMNSFW-Extreme-Realism.safetensors` | 592.2 | 写实向极端档 |
| `HMNSFW_V4_minimax-h3.safetensors` | 568.8 | HMNSFW V4(1216 入库;未接工作流) |
| `High quality.safetensors` | 76.1 | 名字空泛;与另两件显示同大小,但字节与 1216 SHA256 都不同,非同源 |
| `KOOK-MOSS-SFT-观澜.safetensors` | 138.4 | MOSS-SFT 观澜 LoRA(`moss-道劫-t2i.json` 母本配方在役) |
| `Krea2-NSFW/KREA 2 Mystic XXX v3.safetensors` | 218.0 | K2 破限双件之一(Mac 台账 #17,引用 18) |
| `Krea2-NSFW/Krea 2 NSFW V4.safetensors` | 435.9 | K2 破限(Mac 台账 #19,全库零引用) |
| `Krea2-NSFW/Krea 2 pussy.safetensors` | 218.0 | K2 破限双件之二(Mac 台账 #18) |
| `Krea2-NSFW/MysticXXX_KREA2_v4.safetensors` | 218.0 | Mystic XXX v4.0(1216 入库;未接工作流) |
| `Krea2-NSFW/Verite_realism.safetensors` | 435.9 | Krea 2 NSFW V5(1216 入库;未接工作流) |
| `Krea2-功能/Krea2-编辑identity_edit_v1_2.safetensors` | 1,743.6 | K2 编辑(Mac 台账 #3) |
| `Krea2-画风/Krea2-AsianMix_v4_TQD.safetensors` | 223.8 | K2 画风 |
| `Krea2-画风/Krea2-水墨武侠漆艺鎏金_v1.safetensors` | 223.9 | K2 画风 |
| `Krea2-画风/hina_Krea2Turbo_asianMix_v6.0-R4.safetensors` | 223.8 | Krea2 AsianMix v6.0-R4(1217 入库;未接工作流) |
| `Krea2-美学/Krea2-细节滑杆DetailSlider_v1.safetensors` | 11.0 | K2 细节 |
| `MOSS-SFT-DMD-8step-lodestones.safetensors` | 1,134.1 | MOSS DMD 8步 |
| `NSFW Qwen Lora.safetensors` | 152.1 | Qwen 域通用 |
| `Qwen-Image-2.1-viggle-turbo-v0.3-6step-lora-r256.safetensors` | 1,296.2 | Q2.1 viggle 现役(Mac 台账 #25) |
| `Qwen-功能2.1/Qwen2.1 一致性无偏移_GH_V1.0.safetensors` | 152.1 | 一致性 |
| `Qwen-功能2.1/Qwen2.1_万物移除Remove_GH.safetensors` | 152.1 | 移除 |
| `Qwen-功能2.1/Qwen2.1_扩图_GH_3750.safetensors` | 152.1 | 扩图 |
| `Qwen-功能2.1/Qwen21-换头bfs_head_v1.1_qwen_2.1.safetensors` | 248.0 | 换头 |
| `Qwen-功能2.1/Qwen21-换身bfs_body_swap_v1.0_qwen_2.1.safetensors` | 200.0 | 换身 |
| `VNCCS_QI2_PoseStudioV1.1.safetensors` | 152.1 | 姿势工作室 |
| `VNCCS_QI2_PoseStudioV1.safetensors` | 152.1 | 姿势工作室 v1(旧件存留) |
| `VNCCS_QI2_PoseStudioV3.safetensors` | 152.1 | 姿势工作室 v3.0(1216 入库;`qi21-道劫-人物姿势.json` 在役) |
| `elusarcas-qwen2-1-detailer-v1.safetensors` | 76.1 | 细节修(与 thesealpacas 件显示同大小,1216 SHA256 不同,非同源) |
| `h3_character_swap_v1.5.safetensors` | 147.9 | H3 REF2VA 人物身份替换 LoRA；2026-12-08 增量补记，哈希见本台账顶部核账注记 |
| `hina_QwenImage2.1_asianMix_Lora_v3.0-rank64.safetensors` | 320.1 | 社区 asianMix |
| `hina_QwenImage2.1_asianMix_v4.0-R4.safetensors` | 256.1 | Q2.1 AsianMix v4.0-R4(1217 入库;同种子对拍已出,候用户判是否切换) |
| `minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors` | 1,865.6 | H3 FL2V 8 步 turbo(lightx2v/Minimax-h3-Turbo;官方本地 I2V/T2V-480P 模板 Note 的 Model Links 指定件;1217 入库,模板按存盘形态仍被 GGUF 加载器挡住,见顶部补记) |
| `minimax_h3_lms_v1.0_r64.safetensors` | 1,182.2 | TESSERA 细件 |
| `minimax_h3_fl2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors` | 1,865.6 | H3 FL2V 4 步 768p turbo(AIMixer-二采-加速 引用;1218 入库) |
| `minimax_h3_fl2v_turbo_4step_v1.2_768p_comfyui_bf16.safetensors` | 1,865.6 | H3 FL2V 4 步 768p turbo v1.2(1218 入库;同日按用户令升 v1.3 后库内工作流不再引用,原件留库作回退) |
| `minimax_h3_fl2v_turbo_4step_v1.3_768p_comfyui_bf16.safetensors` | 1,865.6 | H3 FL2V 4 步 768p turbo v1.3(lightx2v 仓 2026-10-20 发布;社区-480P 四件与 TTS 测试件引用;1218 入库) |
| `minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors` | 1,865.6 | H3 REF2V 4 步 turbo(官方本地-R2V 的 LoRA 开关引用,默认关;1218 入库) |
| `moss_base_background_tweaker.safetensors` | 8.9 | MOSS Imagefinish tweaker「base」版(Civitai 3011866;画面简化滑杆,未接工作流) |
| `moss_image_sft_banding_fix_L32-36_extra_bf16.safetensors` | 1,080.1 | MOSS banding fix |
| `moss_image_sft_banding_fix_L37-41_bf16.safetensors` | 1,080.1 | MOSS banding fix |
| `moss_sft_4step_chk60000_rank_64_lora_comfyui.safetensors` | 567.1 | MOSS-SFT-Distill-4stepv3(1216 入库;`moss-t2i-dmd-4step.json` 在役) |
| `nsfw-posture-v3.safetensors` | 80.1 | 姿势向 |
| `nvidia_r128.safetensors` | 1,865.6 | **用户令保留**;与 pika_h3_flex 两件显示同大小但字节不同,非同源 |
| `p_q_image_2.1_6_steps_v0.2.safetensors` | 656.2 | Q2.1 6步 v0.2(旧件存疑) |
| `pi_h3_2step_dwd_adapter_int8_convrot.safetensors` | 2,090.6 | pi-H3 2步(pi 线已退役留盘) |
| `pi_h3_4step_dwd_adapter_int8_convrot.safetensors` | 2,090.6 | pi-H3 4步 |
| `pika_h3_flex_fl2va_comfy_bf16.safetensors` | 1,865.6 | Pika H3 flex |
| `pika_h3_flex_ref2va_comfy_bf16.safetensors` | 1,865.6 | Pika H3 flex ref2va |
| `pika_h3_flex_turbo_8step_hd_ref2va.safetensors` | 3,731.1 | H3 turbo 8step HD |
| `pika_turbo_8step_fl2va.safetensors` | 3,731.1 | 同上 fl2va 位 |
| `qi21-mikkoani.safetensors` | 160.1 | 手持道具产线标准 |
| `qwen-image-2.1-restore.safetensors` | 152.1 | 修复 |
| `qwen2.1-detail-fix-2.0.safetensors` | 52.3 | 细节修(Mac 台账 #28) |
| `qwen21_detail_slider_v2.safetensors` | 19.0 | 细节滑杆 |
| `qwen2_1-femaledVaginus-nsfw-v1.3-fine.safetensors` | 608.1 | Q2.1 域 fine 版 |
| `qwen2_1-femaledVaginus-nsfw-v1_3-fine_L22-31.safetensors` | 608.1 | 同上分层版(L22-31) |
| `qwen_image_2.1_turbo_lora_avg_rank_178_bf16.safetensors` | 871.0 | Q2.1 官方 Turbo(Mac 台账 #30,现役档0) |
| `qwen_image_21_ItsGem_face_lora_v1.safetensors` | 304.1 | 人脸 |
| `sensenova_u1.6_8b_mot_8step_lora_bf16.safetensors` | 777.1 | SenseNova 8步加速 |
| `taomate_h3_3step.safetensors` | 1,183.1 | TESSERA 精修 3step |
| `thesealpacas-nsfw-v2.safetensors` | 76.1 | 与 elusarcas 件显示同大小,1216 SHA256 不同,非同源 |
| `tumblr_2.1_v3.safetensors` | 304.1 | 社区风格 |
| `viggle_remake_edit_comfyui.safetensors` | 3,598.3 | Viggle 视频重制(edit) |
| `viggle_remake_swap_comfyui.safetensors` | 3,598.3 | Viggle 视频重制(swap) |

### vae-sol-staging(1 行,6.0 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `Sol-H3-VAE/(8 件)` | 6,171.5 | Sol H3 VAE(staging;带 code/ 目录,件数含代码文件) |

### clip_vision(1 行,3.4 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `clip_vision_g.safetensors` | 3,519.0 | CLIP Vision g(视频线参考图编码) |

### SEEDVR2(3 行,8.1 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `.validation_cache.json` | 0.0 | SEEDVR2 节点的权重校验缓存(非模型) |
| `ema_vae_fp16.safetensors` | 478.1 | SeedVR2 配套 EMA VAE(fp16) |
| `seedvr2_7b_sharp_fp8_e4m3fn.safetensors` | 7,859.2 | SeedVR2 7B 超分(fp8) |

### vosr2(1 行,6.5 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `VOSR2/(5 件)` | 6,649.3 | VOSR2 修复/超分模型包(ema_model + DINOv2 ViT-L/14 + Q2.1 VAE-2D) |

### latent_upscale_models(1 行,0.0 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `qwen21-latent-2x-v1.safetensors` | 12.2 | Q2.1 潜空间 2 倍放大 |

### upscale_models(1 行,0.0 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `RealESRGAN_x4plus_anime_6B.pth` | 17.1 | RealESRGAN x4 动漫超分(6B;写实图禁用) |

### ultralytics(2 行,0.1 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `bbox/face_yolov8m.pt` | 49.6 | 人脸检测 YOLOv8m(bbox) |
| `segm/person_yolov8m-seg.pt` | 52.3 | 人像分割 YOLOv8m-seg |

### face_detection(2 行,0.0 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `face_detection_yunet_2023mar.onnx` | 0.2 | YuNet 人脸检测(INSIGHTFACE) |
| `face_recognition_sface_2021dec.onnx` | 36.9 | SFace 人脸识别(INSIGHTFACE) |

### model_patches(1 行,0.3 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `moss_image_edit.safetensors` | 283.6 | MOSS 编辑补丁(edit LoRA 腿;1126 实况为已落盘) |

### TTS(4 行,6.8 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `faster-whisper-small-multilingual/(5 件)` | 539.9 | Whisper small 多语言(语音识别) |
| `faster-whisper-small.en-d1d751a5/(4 件)` | 463.6 | Whisper small 英文(语音识别) |
| `models--facebook--musicgen-small/(18 件)` | 5,540.0 | MusicGen-small(12-16 音乐/音效改走引擎役迁到 Windows;`audio`、`sfx` 下各有一条目录联接指向这里) |
| `wavlm-base-plus-sv-feb593a6/(3 件)` | 385.9 | WavLM base+ 声纹(说话人验证) |

### configs(1 行,0.0 GB)

| 件 | 大小(MB) | 说明 |
|---|---|---|
| `configs/(11 件)` | 0.0 | ComfyUI 自带的 SD1/SD2 推理配置模板(yaml) |

## 三、异常与孤儿件(2026-12-17 实测;仅记录不动盘)

| # | 异常 | 位置 | 判断 |
|---|---|---|---|
| 1 | `.ok` 标记在、权重本体缺 | `diffusion_models/fastvideo_fasth3_8step_v2_pruned_int8_convrot.safetensors.ok` | 下完后本体被移走/删,标记残留(沿用 11-26 判断) |
| 2 | `.ok` 标记在、权重本体缺 | `latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors.ok` | 下完后本体被移走/删,标记残留(沿用 11-26 判断) |
| 3 | `.ok` 标记在、权重本体缺 | `loras/ltx-2.5-22b-distilled-lora-450-bf16.safetensors.ok` | 下完后本体被移走/删,标记残留(沿用 11-26 判断) |
| 4 | `.ok` 标记在、权重本体缺 | `taehv/taeltx2_3_wide.pth.ok` | 下完后本体被移走/删,标记残留(沿用 11-26 判断) |
| 5 | **不足 1 MB 的权重文件(近空壳)** | `diffusion_models/drama3-line-head.safetensors`(8,464 字节) | 只有头没有权重;要用须先补 |
| 6 | 断点残片 | `TTS/faster-whisper-small-multilingual/model.bin.p5`(76.2 MB) | 疑似分块下载残留 |
| 7 | 显示同大小、未算哈希 | `loras/Qwen-功能2.1/Qwen2.1 一致性无偏移_GH_V1.0.safetensors`、`loras/VNCCS_QI2_PoseStudioV3.safetensors` | 存疑注记 |
| 8 | 结案:11-26 的「同大小疑同源改名」存疑注记 | `High quality`、`elusarcas`、`thesealpacas` 三件及全部同大小组 | 1216 全库逐件 SHA256:11 组同大小权重哈希均不同;已算哈希的 99 件里同哈希重复件 0 组;非同源 |

## 四、总量对账

| 位置 | 实测体积 |
|---|---|
| 引擎家 models/ 全树(去重) | 398.0 GB(diffusion_models 131.3 GB + text_encoders 131.5 GB + loras 43.2 GB + checkpoints 34.3 GB + controlnet 14.1 GB + vae 12.4 GB + vae-sol-staging 6.0 GB;其余为 SEEDVR2 8.1 GB、TTS 6.8 GB、clip_vision 3.4 GB、configs 0.0 GB、face_detection 0.0 GB、latent_upscale_models 0.0 GB、model_patches 0.3 GB、ultralytics 0.1 GB、upscale_models 0.0 GB、vosr2 6.5 GB 及零头) |
| 其中 §一 无审查/破限/NSFW 重点区 | 63.3 GB(破限 TE 39.6 + 无审查 DiT 19.5 + NSFW LoRA 4.1;LM Studio 无审查 LLM 见下行,不计入引擎家) |
| LM Studio D:\AIModes | ≈ 49 GB(2026-11-26 读数;本次未重扫) |

## 五、核账口径

- 扫描通道(2026-12-17 起):ssh + Python 标准库只读遍历(源码经标准输入送过去跑,Windows 零落盘;清单以 ASCII 转义的 JSON 回传)。2026-11-26 版为 winremote MCP `Shell`(PowerShell 递归枚举 → UTF-8 文件落盘 → `FileRead` 回读),中文文件名零控制台直传。
- 大小为 NTFS 字节数换算 MB(1 MB = 1,048,576 B),一位小数;GB = 1024 MB。`.ok` 标记与 `put_*_here` 占位文件不计入总量;经目录联接重复出现的件只计一次。
- 「存疑注记」= 显示同大小未做哈希对账,断言留空待验(哈希门:sha256/md5 现测为准,禁抄表)。
- 本台账与 Mac 侧 [LoRA库存台账.md](LoRA库存台账.md) 分机分立;跨机同名件以各自盘上实物为准。
- 引擎家真源不随部署换新:引擎家 `daojie-data`/模型部署链路不写 Win 引擎家(见 engine-daojie-data-seed-gap 案),装机对账按本台账实物。
