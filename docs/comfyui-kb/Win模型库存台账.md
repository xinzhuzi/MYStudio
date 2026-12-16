# Win 模型库存台账

最后核账:2026-11-26
扫描快照日:2026-11-26(winremote MCP Shell 实盘全树扫描,枚举结果走 UTF-8 文件落盘回读,控制台零中文;扫描时引擎家无生成任务)

> **2026-12-08 增量补记**:CSR 试跑新放入 `loras/h3_character_swap_v1.5.safetensors`(155,110,792 B, SHA256 `8f2c3c3eba161df8d0c6099598b4730f641f5ce01e04cd16d2427cff8a35218f`，与作者仓库 SHA256SUMS 相符)。本次只核该文件及其哈希，不代表重新扫描全库；下次全量核账时再更新快照日期与总量。

> **2026-12-16 增量补记**:①全库核对(193 件 / 395.7 GiB;99 个权重件全部现算 SHA256 与上游比对:50 件哈希同上游、1 件同字节、48 件上游无对应文件),证据与脚本在本机 `~/.zcode/mystudio-local/win-model-audit-1216/`(不入库)。②新入 5 件 LoRA,逐件 SHA256 复核、旧件原位不动:`loras/moss_sft_4step_chk60000_rank_64_lora_comfyui.safetensors`(594,633,680 B,MOSS-SFT-Distill-4stepv3)、`loras/VNCCS_QI2_PoseStudioV3.safetensors`(159,436,400 B,v3.0)、`loras/HMNSFW_V4_minimax-h3.safetensors`(596,449,856 B,V4)、`loras/Krea2-NSFW/Verite_realism.safetensors`(457,111,960 B,Krea 2 NSFW V5)、`loras/Krea2-NSFW/MysticXXX_KREA2_v4.safetensors`(228,587,656 B,v4.0);合计 2,036,219,552 B ≈ 1.90 GiB。③在役工作流已切引用(役 `12-16-lora-update-switch-refs`):`MossImage/moss-t2i-dmd-4step.json` → 4步蒸馏 v3(同役修掉该件具名槽残留的母本配方)、`QwenImage2.1/4_姿势编辑/qi21-道劫-人物姿势.json` → PoseStudio V3;Krea2 两件与 HMNSFW V4 只入库、未接工作流。④未下:Civitai 登录墙当时挡住 3 件(asianMix Q2.1 v4 / MOSS imagefinish sft / asianMix Krea2 v6),1217 其中 2 件经镜像入库、见下条。本次未重扫全库,总量待下次全量核账更新。

> **2026-12-17 增量补记**:Civitai 登录墙挡住的 3 件里,2 件经公开镜像按 SHA256 对上后入库(下载恒在 Windows 本机;旧件原位不动):`loras/Krea2-画风/hina_Krea2Turbo_asianMix_v6.0-R4.safetensors`(234,716,440 B,SHA256 `e7cab053ac469f0cce5b6be1fe758b7d8be023dc94254f28710518455590551e`;Civitai 2746042「v6.0 - R4」;镜像=作者 Hugging Face 仓 `hinablue/1125-Krea2Turbo-Asian-Utopian`)、`loras/hina_QwenImage2.1_asianMix_v4.0-R4.safetensors`(268,494,144 B,SHA256 `a28de7f305d2e62db376c5e8157a28143191444a3b58aaa580b59135b4102e47`;Civitai 1905553「v4.0 - R4 - Q2.1」;镜像=ModelScope `bozoyan/Qwen-Hina-asianMix`)。两件均只入库、未接工作流(Krea2 与无审查文生图线的在役件仍指旧版,切换须先对拍)。仍缺 1 件:`imagefinish-sft-epoch0150-step000150.safetensors`(9,372,144 B,SHA256 `f07fe895c110e33df8002039588d47ee412f2646cce273b89b5aff5b4925b35c`;Civitai 3011866),Hugging Face 与 ModelScope 均无同哈希镜像,候用户提供 Civitai 令牌。1216–1217 累计新入 7 件 LoRA,合计 2,539,430,136 B ≈ 2.36 GiB。装机侧:Windows 装机包(`D:\MYStudio`)内上条③的两份在役工作流已热覆盖为新版(原 CRLF 旧件备份在 `E:\IP\tmp\wf-hotfix-1217\backup\`);Mac 装机包已于 1217 01:05 经标准打包链覆盖安装更新(`app.asar` SHA256 `47749123f221c1709232f4a32984879e7d5270841bb83b9329c240b7fc7a28d9`,装机冒烟与启动验证通过,包内上述两份在役工作流为新版),两机装机 App 的工作流库至此一致。首轮打包(1217 00:24)装机冒烟 3 项红、曾装回原版,成因与处置:设置页标题改名后冒烟逐字预期未同步(`adf5a1077` 已同步)、系统临时目录堆积(顶层 7,335 条)致进项目慢于冒烟首屏 1.5 秒窗口(给打包链指专用空临时目录后转绿)。

> **范围**:Windows 生产机(zbj@192.168.0.101,i7-14700KF / RTX PRO 4000 24G)上全部已下载模型权重。
> **两处模型家**:
> ① 引擎家 `E:\IP\漫影工作室\comfyui\models\`(ComfyUI 引擎用,约 366 GB);
> ② LM Studio `D:\AIModes\`(GGUF 文本模型,约 49 GB)——**注意 `C:\Users\ZBJ\.lmstudio\models` 为空壳,LM Studio 实际模型目录指到 D:\AIModes,找模型别找错层**。
> **关联文档**:[LoRA库存台账.md](LoRA库存台账.md)(Mac 侧 LoRA 引用计数台账)、[分镜H3视频产线.md](分镜H3视频产线.md) §三(Win 24G 结构性事实)、[LMStudio-Windows远程排查.md](LMStudio-Windows远程排查.md)。
> **口径**:本台账只盘点不裁决;删除/清理一律候用户逐项勾选后另轮执行(同 LoRA 台账两步制)。

## 一、无审查 / 破限 / NSFW 重点区

### A. 去审查文本编码器(Heretic 系,4 件 ≈ 40.5 GB)

| 件(相对 models/) | 大小 | 说明 |
|---|---|---|
| `text_encoders/Qwen3-VL-32B-Ultra-Heretic-H3-L0-49-Q4_K_M.gguf` | 14,240.5 MB | H3 视频线破限 TE(Ultra Heretic,0–49 层去审查,Q4_K_M) |
| `text_encoders/Qwen3-VL-32B-Ultra-Heretic-H3-L0-49-mmproj-f16.gguf` | 1,141.4 MB | 上件配套视觉投影(f16) |
| `text_encoders/qwen3vl_8b_bf16_heretic.safetensors` | 16,722.0 MB | Q2-1 图片线破限 TE(pottokao Heretic;**30+ 工作流引用,在役勿删**,Mac 台账有档) |
| `text_encoders/qwen3-vl-4b-heretic.safetensors` | 8,464.5 MB | 4B 破限 TE(K2 时代遗留) |

### B. 无审查 DiT 底模(1 件 ≈ 20 GB)

| 件(相对 models/) | 大小 | 说明 |
|---|---|---|
| `diffusion_models/Cobijada_H3_Hybrid_Uncensored_pruned_hybrid_int8_convrot_pruned.safetensors` | 19,998.9 MB | H3 无审查混合底模(int8_convrot 本地转换版;带 .ok 校验标记) |

### C. NSFW LoRA(9 件 ≈ 2.7 GB)

| 件(相对 models/loras/) | 大小 | 说明 |
|---|---|---|
| `HMNSFW-Extreme-Realism.safetensors` | 592.2 MB | 写实向极端档 |
| `qwen2_1-femaledVaginus-nsfw-v1.3-fine.safetensors` | 608.1 MB | Q2.1 域 fine 版 |
| `qwen2_1-femaledVaginus-nsfw-v1_3-fine_L22-31.safetensors` | 608.1 MB | 同上分层版(L22-31) |
| `NSFW Qwen Lora.safetensors` | 152.1 MB | Qwen 域通用 |
| `nsfw-posture-v3.safetensors` | 80.1 MB | 姿势向 |
| `thesealpacas-nsfw-v2.safetensors` | 76.1 MB | 与 `High quality.safetensors`、`elusarcas-qwen2-1-detailer-v1.safetensors` 显示同大小(76.1 MB),**疑同源改名,未做哈希对账,存疑注记** |
| `Krea2-NSFW/KREA 2 Mystic XXX v3.safetensors` | 218.0 MB | K2 破限双件之一(Mac 台账 #17,引用 18) |
| `Krea2-NSFW/Krea 2 pussy.safetensors` | 218.0 MB | K2 破限双件之二(Mac 台账 #18) |
| `Krea2-NSFW/Krea 2 NSFW V4.safetensors` | 435.9 MB | K2 破限(Mac 台账 #19,全库零引用) |

注:`High quality.safetensors`(76.1 MB)本体是否 NSFW 未定谳,暂列 §二 LoRA 区存疑注记。K2 线本体已退役,NSFW 三件为遗留库存。

### D. LM Studio 无审查 LLM(1 套 ≈ 6.2 GB,在 `D:\AIModes\HauhauCS\`)

| 件 | 大小 | 说明 |
|---|---|---|
| `Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf` | 5,366 MB | 9B 无审查文本模型,Aggressive 破限档 |
| `mmproj-Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-BF16.gguf` | 879 MB | 配套视觉投影 |

## 二、产线模型全量(引擎家 models/,按类别)

### diffusion_models(15 件,131.3 GB)

| 件 | 大小 | 域 |
|---|---|---|
| `minimax_h3_fl2va_pruned_int8_convrot.safetensors` | 19,998.9 MB | H3 视频主底模 |
| `minimax_h3_image_pruned_int8_convrot.safetensors` | 20,007.4 MB | H3-Image 33B |
| `Cobijada_H3_Hybrid_Uncensored_…`(见 §一.B) | 19,998.9 MB | H3 无审查 |
| `drama3-t8-w4a8.safetensors` | 23,463.8 MB | Drama3 TTS 线底模 |
| `drama3-text-head.safetensors` | 985.5 MB | Drama3 文本头 |
| `drama3-line-head.safetensors` | **0 MB** | **0 字节空壳,见 §三异常** |
| `qwen_image_2.1_bf16.safetensors` | 13,571.1 MB | Q2-1 图片底模(满血) |
| `qwen_image_2.1_int8_convrot.safetensors` | 6,920.6 MB | Q2-1 int8 生产版 |
| `Qwen/qwen_image_2.1_turbo_int8_convrot.safetensors` | 6,920.6 MB | Q2-1 turbo |
| `moss_image_sft_bf16.safetensors` | 9,693.8 MB | MOSS 图片 SFT |
| `Krea2/krea2_turbo_int8_convrot.safetensors` | 12,867.6 MB | K2 turbo(线已退役,件在库) |
| `fastvideo_fasth3_8step_v2_pruned_int8_convrot.safetensors.ok` | — | **孤儿标记,本体缺失** |

### text_encoders(13 件,119.4 GB)

| 件 | 大小 | 域 |
|---|---|---|
| `qwen3.5_9b_bf16.safetensors` | 18,411.9 MB | Q3.5 9B 满血 |
| `qwen3.5_9b_int8_convrot.safetensors` | 9,296.5 MB | Q3.5 9B int8 |
| `qwen3.5_9b_qwen_image_2.1_pe_t2i.int8_convrot.safetensors` | 9,032.3 MB | PE-T2I 提示词增强 |
| `qwen3.5_9b_qwen_image_2.1_pe_i2i.int8_convrot.safetensors` | 9,032.3 MB | PE-I2I |
| `qwen3.5_9b_w4a8_gptq.safetensors` | 7,003.4 MB | Q3.5 9B W4A8 |
| `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` | 14,960.4 MB | H3 官方 TE(量化本) |
| `qwen3vl_8b_int8_convrot.safetensors` | 8,917.6 MB | Q3VL 8B int8(正常审查版) |
| `qwen3vl_4b_fp8_scaled.safetensors` | 4,999.6 MB | Q3VL 4B fp8 |
| Heretic 系 4 件(见 §一.A) | ≈ 40.5 GB | 破限 |

### checkpoints(2 件,18.0 GB)

| 件 | 大小 | 域 |
|---|---|---|
| `sensenova_u1.6_8b_mot_int8_convrot.safetensors` | 16,812.2 MB | SenseNova U1.6(1126 装机) |
| `sam3.1_multiplex_fp16.safetensors` | 1,664.7 MB | SAM 3.1 multiplex |

### controlnet(2 件 + 1 json,14.4 GB)

| 件 | 大小 |
|---|---|
| `Qwen-Image-2.1-Fun-Controlnet-Union-ComfyUI.safetensors` | 7,201.2 MB |
| `Qwen-Image-2.1-Fun-Controlnet-Union.safetensors` | 7,201.2 MB |

### vae(9 件,12.4 GB)+ vae-sol-staging(6.2 GB)

| 件 | 大小 | 域 |
|---|---|---|
| `minimax_h3_video_vae_fp16.safetensors` | 4,966.6 MB | H3 视频 VAE |
| `minimax_h3_video_vae_int8_convrot.safetensors` | 2,680.8 MB | H3 视频 VAE int8 |
| `drama3-codec.safetensors` | 1,493.1 MB | Drama3 编解码 |
| `minimax_h3_image_vae_fp16.safetensors` | 1,114.4 MB | H3-Image VAE |
| `minimax_h3_audio_vae_fp32.safetensors` | 577.2 MB | H3 音频 VAE |
| `qwen_image_2.1_vae_bf16.safetensors` | 644.2 MB | Q2.1 VAE |
| `texture_fix_vae_for_qwen_image_2.1_bf16.safetensors` | 644.2 MB | 修质感 VAE(_reference-chain 现役,MPS/CPU+fp32 口径见 qi21-vae-cpu-fp32.md) |
| `qwen_image_vae.safetensors` | 242.0 MB | Q2(gen-1)VAE |
| `flux2-vae.safetensors` | 320.6 MB | FLUX.2 |
| `vae-sol-staging/Sol-H3-VAE/sol_h3_vae.safetensors` | 6,171.5 MB | Sol H3 VAE(staging,带 code/ 目录) |

### loras 根层产线件(≈ 34 GB)

| 件 | 大小 | 域 |
|---|---|---|
| `h3_character_swap_v1.5.safetensors` | 148.0 MB | H3 REF2VA 人物身份替换 LoRA；2026-12-08 增量补记，哈希见本台账顶部核账注记 |
| `pika_h3_flex_turbo_8step_hd_ref2va.safetensors` | 3,731.1 MB | H3 turbo 8step HD |
| `pika_turbo_8step_fl2va.safetensors` | 3,731.1 MB | 同上 fl2va 位 |
| `viggle_remake_edit_comfyui.safetensors` | 3,598.3 MB | Viggle 视频重制(edit) |
| `viggle_remake_swap_comfyui.safetensors` | 3,598.3 MB | Viggle 视频重制(swap) |
| `pi_h3_2step_dwd_adapter_int8_convrot.safetensors` | 2,090.6 MB | pi-H3 2步(pi 线已退役留盘) |
| `pi_h3_4step_dwd_adapter_int8_convrot.safetensors` | 2,090.6 MB | pi-H3 4步 |
| `nvidia_r128.safetensors` | 1,865.6 MB | **用户令保留**;与 pika_h3_flex 两件显示同大小,疑同源未对哈希 |
| `pika_h3_flex_fl2va_comfy_bf16.safetensors` | 1,865.6 MB | Pika H3 flex |
| `pika_h3_flex_ref2va_comfy_bf16.safetensors` | 1,865.6 MB | Pika H3 flex ref2va |
| `Qwen-Image-2.1-viggle-turbo-v0.3-6step-lora-r256.safetensors` | 1,296.2 MB | Q2.1 viggle 现役(Mac 台账 #25) |
| `taomate_h3_3step.safetensors` | 1,183.1 MB | TESSERA 精修 3step |
| `minimax_h3_lms_v1.0_r64.safetensors` | 1,182.2 MB | TESSERA 细件 |
| `MOSS-SFT-DMD-8step-lodestones.safetensors` | 1,134.1 MB | MOSS DMD 8步 |
| `moss_image_sft_banding_fix_L32-36_extra_bf16.safetensors` | 1,080.1 MB | MOSS banding fix |
| `moss_image_sft_banding_fix_L37-41_bf16.safetensors` | 1,080.1 MB | MOSS banding fix |
| `qwen_image_2.1_turbo_lora_avg_rank_178_bf16.safetensors` | 871.0 MB | Q2.1 官方 Turbo(Mac 台账 #30,现役档0) |
| `sensenova_u1.6_8b_mot_8step_lora_bf16.safetensors` | 777.1 MB | SenseNova 8步加速 |
| `p_q_image_2.1_6_steps_v0.2.safetensors` | 656.2 MB | Q2.1 6步 v0.2(旧件存疑) |
| `hina_QwenImage2.1_asianMix_Lora_v3.0-rank64.safetensors` | 320.1 MB | 社区 asianMix |
| `qwen_image_21_ItsGem_face_lora_v1.safetensors` | 304.1 MB | 人脸 |
| `tumblr_2.1_v3.safetensors` | 304.1 MB | 社区风格 |
| `Krea2-功能/Krea2-编辑identity_edit_v1_2.safetensors` | 1,743.6 MB | K2 编辑(Mac 台账 #3) |
| `Krea2-画风/Krea2-AsianMix_v4_TQD.safetensors` | 223.8 MB | K2 画风 |
| `Krea2-画风/Krea2-水墨武侠漆艺鎏金_v1.safetensors` | 223.9 MB | K2 画风 |
| `Krea2-美学/Krea2-细节滑杆DetailSlider_v1.safetensors` | 11.0 MB | K2 细节 |
| `Qwen-功能2.1/Qwen2.1 一致性无偏移_GH_V1.0.safetensors` | 152.1 MB | 一致性 |
| `Qwen-功能2.1/Qwen2.1_万物移除Remove_GH.safetensors` | 152.1 MB | 移除 |
| `Qwen-功能2.1/Qwen2.1_扩图_GH_3750.safetensors` | 152.1 MB | 扩图 |
| `Qwen-功能2.1/Qwen21-换头bfs_head_v1.1_qwen_2.1.safetensors` | 248.0 MB | 换头 |
| `Qwen-功能2.1/Qwen21-换身bfs_body_swap_v1.0_qwen_2.1.safetensors` | 200.0 MB | 换身 |
| `qwen-image-2.1-restore.safetensors` | 152.1 MB | 修复 |
| `VNCCS_QI2_PoseStudioV1.1.safetensors` / `V1.safetensors` | 152.1 MB ×2 | 姿势工作室 |
| `qwen2.1-detail-fix-2.0.safetensors` | 52.3 MB | 细节修(Mac 台账 #28) |
| `qwen21_detail_slider_v2.safetensors` | 19.0 MB | 细节滑杆 |
| `qi21-mikkoani.safetensors` | 160.1 MB | 手持道具产线标准 |
| `elusarcas-qwen2-1-detailer-v1.safetensors` | 76.1 MB | 细节修 |
| `High quality.safetensors` | 76.1 MB | **名字空泛,与另两件 76.1 MB 同大小,存疑未对哈希** |
| `ltx-2.5-22b-distilled-lora-450-bf16.safetensors.ok` | — | **孤儿标记,本体缺失** |

### 其他类别

| 类别 | 件 | 大小 |
|---|---|---|
| clip_vision | `clip_vision_g.safetensors` | 3,519.0 MB |
| SEEDVR2 | `seedvr2_7b_sharp_fp8_e4m3fn.safetensors` + `ema_vae_fp16.safetensors` | 7,859.2 + 478.1 MB |
| vosr2 | `VOSR2/checkpoints/ema_model.safetensors` + `dinov2_vitl14.safetensors` + `Qwen-Image-vae-2d/diffusion_pytorch_model.safetensors` | 5,318.1 + 1,161.1 + 170.2 MB |
| latent_upscale | `qwen21-latent-2x-v1.safetensors`(+ ltx 孤儿标记) | 12.2 MB |
| upscale_models | `RealESRGAN_x4plus_anime_6B.pth` | 17.1 MB |
| ultralytics | `bbox/face_yolov8m.pt` + `segm/person_yolov8m-seg.pt` | 49.6 + 52.3 MB |
| face_detection | yunet + sface onnx | 37.1 MB |
| model_patches | `moss_image_edit.safetensors` | 283.6 MB |
| taehv | `taeltx2_3_wide.pth.ok`(**孤儿标记**) | — |
| TTS | `faster-whisper-small-multilingual`(461.1 MB)、`faster-whisper-small.en-d1d751a5`(461.1 MB)、`wavlm-base-plus-sv-feb593a6`(385.8 MB) | ≈ 1.36 GB |

### LM Studio 其余(D:\AIModes,正常审查版,≈ 43 GB)

| 件 | 大小 | 说明 |
|---|---|---|
| `lmstudio-community/Qwen3-VL-30B-A3B-Instruct-GGUF`(Q4_K_M + mmproj F16) | 17,697 + 1,033 MB | 30B 视觉 MoE |
| `nerkyor/Qwen3.8-27B-Coder390`(EfficientThink Q6_K-MTP + mmproj Q8) | 22,104 + 600 MB | 27B 代码推理 |
| `lmstudio-community/Qwen3-VL-4B-Instruct-GGUF`(Q4_K_M + mmproj F16) | 2,382 + 797 MB | 4B 视觉 |

## 三、异常与孤儿件(2026-11-26 实测;仅记录不动盘)

| # | 异常 | 位置 | 判断 |
|---|---|---|---|
| 1 | `.ok` 标记在、权重本体缺 | `diffusion_models/fastvideo_fasth3_8step_v2_pruned_int8_convrot.safetensors.ok` | 下完后本体被移走/删,标记残留 |
| 2 | 同上 | `loras/ltx-2.5-22b-distilled-lora-450-bf16.safetensors.ok` | 同上 |
| 3 | 同上 | `latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors.ok` | 同上 |
| 4 | 同上 | `taehv/taeltx2_3_wide.pth.ok` | 同上 |
| 5 | **0 字节文件** | `diffusion_models/drama3-line-head.safetensors` | 空壳(text-head 985.5 MB 是好的);若 Drama3 线要起用须先补 |
| 6 | 断点残片 | `TTS/faster-whisper-small-multilingual/model.bin.p5`(76.2 MB) | 疑似分块下载残留,`model.bin` 本体 461.1 MB 完整在位 |

## 四、总量对账

| 位置 | 实测体积 |
|---|---|
| 引擎家 models/ 全树 | ≈ 366 GB(loras 40.7 GB + diffusion 131.3 GB + text_encoders 119.4 GB + vae 12.4+6.0 GB + controlnet 14.4 GB + checkpoints 18.0 GB + SEEDVR2 8.1 GB + vosr2 6.5 GB + 其余零头) |
| 其中 §一 无审查/破限/NSFW 重点区 | ≈ 69.4 GB(Heretic TE 40.5 + Uncensored DiT 20 + NSFW LoRA 2.7 + LM Studio Uncensored LLM 6.2) |
| LM Studio D:\AIModes | ≈ 49 GB |

## 五、核账口径

- 扫描通道:winremote MCP `Shell`(PowerShell 递归枚举 → UTF-8 文件落盘 → `FileRead` 回读),中文文件名零控制台直传。
- 大小为 NTFS 字节数换算 MB(1 MB = 1,048,576 B),一位小数;`.ok` 零字节标记不计件。
- 「存疑注记」= 显示同大小未做哈希对账,断言留空待验(哈希门:sha256/md5 现测为准,禁抄表)。
- 本台账与 Mac 侧 [LoRA库存台账.md](LoRA库存台账.md) 分机分立;跨机同名件以各自盘上实物为准。
- 引擎家真源不随部署换新:引擎家 `daojie-data`/模型部署链路不写 Win 引擎家(见 engine-daojie-data-seed-gap 案),装机对账按本台账实物。
