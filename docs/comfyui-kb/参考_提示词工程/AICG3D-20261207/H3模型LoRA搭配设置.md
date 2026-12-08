MINIMAX H3 · LOCAL STACK GUIDE

# H3 模型 / LoRA *搭配设置*

面向本地 ComfyUI 的 MiniMax H3 工作流整理：底座模型分级、加速蒸馏 LoRA 的步数契约、功能与风格 LoRA 的分区归属和推荐强度，以及按文戏、短剧、武戏、动作迁移等场景落地的采样方案。所有条目均标注信息来源等级，方便你回到本地基线复核。

**免责说明：**本页为**个人经验整理与本地实测汇总，非官方标准测试参数**。模型版本、量化方式、显卡显存与自定义节点不同，结果会有差异；正式出片前请保留一条官方 base 基线做对照，不要凭单条样片下结论。

核心原则 底座分级 加速 LoRA 功能 LoRA 场景方案 Sigma 要点 自查清单

官方文档 Comfy / MiniMax 官方教程与模板 模型卡 权重自带元数据 / 发布说明 社区实测 第三方工作流与社区指南 本地元数据 文件头直读 待实测 无公开卡片，沿用基线契约

01 CORE PRINCIPLES

## 四条先记住的搭配原则

下面四条决定了一个 H3 工作流是稳定出片还是互相打架，比任何单条 LoRA 强度都重要。

### 蒸馏不叠加

蒸馏 checkpoint 与加速蒸馏 LoRA 属于同一条提速路线，**不能两个一起挂**。在已经蒸馏过的底座上再叠 turbo / DMAD / PDMD 适配器，会破坏采样阶梯，输出容易畸变、撕裂。

### 分区要对应

LoRA 按 FL2VA / REF2VA 分区训练：挂在不对应的分区权重上，增益打折甚至起反作用。角色替换类几乎全是 REF2VA 线，真人写实类多为 FL2VA 线，选型时先看归属。

### 步数随底座走

蒸馏模型的步数是训练时写死的（2 / 3 / 4 / 6 / 8 步），随意改步数质量会掉；base 与 SFT 微调底座才跑 15–20 步自由调度。步数、采样器、调度器三者必须同属一条路线。

### VAE 分预览与出片

轻量 lite VAE 解码快但画质仅供预览，正式出片换回标准 video VAE；RelayVSR 的 x2 / x4 模型必须配同档 Flash VAE，音频轨保持原片。

02 BACKBONE MODELS

## 底座模型分级与采样契约

本地 10 个 H3 底座按性质分三档：蒸馏 checkpoint、官方 base、第三方 SFT 微调。档位不同，可用的步数与 LoRA 生态完全不同。

### A 类 · 蒸馏 checkpoint

步数写死 · 不可再叠加速 LoRA

| 模型文件 | 定位 | 步数 / 采样 | CFG · Shift | 限制与备注 | 来源 |
|---|---|---|---|---|---|
| fastvideo_fasth3_8step_v2_pruned_bf16DMD2 8 步蒸馏 | 文生 / 首尾帧草稿，T2AV 路线 | 固定 8 步 res_multistep · simple | CFG 1 视频 10 / 音频 3 | 无参考图能力；不可再叠任何加速 LoRA；VSA keep 10%、20% 起；帧网格 17k+5。 | 官方文档 |
| minimax_h3_ref2va_hyperflow_flash_int8_convrot另有 14B-Q8_0 GGUF 版 | 14B 低秩压缩，全能参考极速出片 | 4 速度 / 6 默认 / 8 质量 euler · simple | CFG 1.0 无负向提示词 | ⚠️ 全量 31B 的 H3 LoRA 不能挂在它上面；LoRA 生态受限。 | 社区实测 |
| PRISM_DMAD_PDMD_int8DMAD + PDMD 融合 full transformer | 4 步带音频成片 | 4 步 PDMD / DMAD 路线调度 | CFG 1 视频 12 / 音频 2–3 | 蒸馏 full 路线，不再叠加其他加速 LoRA。 | 社区实测 |
| minimax_h3_ref2va_viggle_pruned_int8_convrotViggle-Animate DMD 蒸馏 | 人物替换 / 动作迁移专用 | 4 步（3 次前向） 专用 DMD 调度 | CFG 1 flow shift 3 | 不加载文本编码器；输入 = 驱动视频 + 一张重绘帧；步数再多会过锐化。 | 模型卡 |

### B 类 · 官方 base 未蒸馏

20 步基准 · 可挂功能 / 风格 LoRA

| 模型文件 | 定位 | 步数 / 采样 | CFG · Shift | 备注 | 来源 |
|---|---|---|---|---|---|
| minimax_h3_fl2va_int8_convrot | 官方 FL2VA 底座：文生 / 图生 / 首尾帧 | 默认 20 步（运动不足可 25） res_multistep · simple | CFG 1 10 / 3 | 只有需要提速时才挂对应 fl2v turbo 8 步 LoRA。 | 官方文档 |
| minimax_h3_ref2va_bf16 | 官方 REF2VA 完整版，多参考一致性兜底 | 20–25 步 res_multistep · simple | CFG 1 10 / 3 | 参考必须锁住时优先 20–25 步；风格 LoRA 与参考竞争，强度压到 0.5 以下。 | 官方文档 |

### C 类 · 第三方 SFT 微调底座

沿用 base 调度 · 需基线对照实测

| 模型文件 | 定位 | 建议步数 / 采样 | 备注 | 来源 |
|---|---|---|---|---|
| DasiwaMinimaxH3_V4_int8文戏 · 对话 · 情绪特写 · 中等动态 | ref2va 线叙事微调 | 20 步 euler 或 res_multistep · simple | 面部特写段可关闭稀疏注意力保细节；无官方步数卡，先跑 20 步基线。 | 待实测 |
| Cobijada_H3_Hybrid_Uncensored_pruned参考一致性向 hybrid 融合 | 多参考一致性优先 | 20–25 步 同上 | fused / hybrid 类权重按 Loader 约定放 FL2VA 槽即可，REF2VA 槽可留空。 | 待实测 |
| Minimax-h3_Singularity_ref2va_v2_int8高动态 · 复杂特效 · 武戏 | ref2va 线动作向微调 | 20 步（复杂打斗 25） 同上 | 动作段注意力建议选 Kitchen 而非 Sage，减少虚影；无官方步数卡，保留基线对照。 | 待实测 |

03 SPEED / DISTILL LORAS

## 加速蒸馏 LoRA 台账（互斥组）

下面每条只应挂在 base / SFT 底座上，**同一时刻只选一条**；不要与蒸馏 checkpoint 叠加，也不要两条加速 LoRA 同时启用。

| LoRA 文件 | 步数契约 | 搭配底座 | 强度 · Shift | 关键备注 | 来源 |
|---|---|---|---|---|---|
| pika_h3_flex_ref2va_v1_bf16 | 6 步 lcm + ManualSigmas 1000/750/500/250/100/40/0 | 官方 ref2va base | 强度 1.0 shift 12 / 3 | 七值 sigma 表缺一不可；禁止再叠 turbo / Lightning 类 LoRA。 | 官方文档 |
| minimax_h3_ref2v_turbo_8step_v1.0_768p | 8 步 euler / res_multistep · simple | fl2va 底座（本地元数据 base=fl2va_bf16） | 强度 1.0 12 / 3 | LightX2V 线 8 步版；官方 R2V turbo 另有 4 步规格，别混。 | 本地元数据 |
| dmad_minimax_h3_8step_full_critic | 8 步 DMAD 调度 | H3 T2VA base | 强度 1.0 12 / 2 | critic 全训练骨干；无 CFG。 | 本地元数据 |
| minimax_h3_DMAD_4step_full_lora_rank_39_bf16 | 4 步 DMAD 调度 | H3 base | 强度 1.0 12 / 2 | 4 步 DMAD 通用款。 | 本地元数据 |
| minimax_h3_dmad_full_dareties_v4_step600 | 4 步 DMAD 调度 | H3 base | 强度 1.0 12 / 2 | 由 4step full critic 转换而来。 | 本地元数据 |
| minimax_h3_turbo_v4_step600_ema_DasiwaREF2VAHybridV1_0 | 4 步 Euler；社区甜点 6–8 步、0.6–0.8 | ⚠️ 精确绑定 Dasiwa REF2VA Hybrid V1.0（SHA256 校验） | 强度 1.0 — | 本地 Dasiwa 是 V4，与它不是同一文件，强插兼容性未验证，勿直接使用。 | 本地元数据 |
| pi_h3_2step_dwd_adapter_int8 pi_h3_4step_dwd_adapter_int8 | 2 / 4 步 DWD 专用 pi-Flow 调度节点 | fl2va_pruned 底座 | 强度 1.0 | 跳过 VAE 解码路径，需配套 pi-H3 节点链。 | 社区实测 |
| taomate_h3_3step_comfy | 3 步 配套调度 | H3 base | 强度 1.0 | rank128，极速生成款。 | 本地元数据 |

04 FUNCTION / STYLE LORAS

## 功能与风格 LoRA 台账（可叠加）

这类非蒸馏 LoRA 可以和底座搭配叠加，但注意分区归属；同类效果（如运动修复）二选一即可，避免权重互相抵消。

### 真人 / 面部

| LoRA 文件 | 分区归属 | 推荐强度 | 触发词 / 备注 |
|---|---|---|---|
| h3-realism-people-t2v-i2v-r2v 照片级真实人物 | fl2va | 0.6 – 0.8 | 触发 r34l1sm；通用真人质感。 |
| minimax-h3-facial-realism-closeup-cp2000 皮肤真实面部特写 | base | 0.6 – 0.8 | 触发 Facial Realism；仅面部特写段挂，全景容易糊。 |

### 电影质感 / 锐化细节

| LoRA 文件 | 分区归属 | 推荐强度 | 备注 |
|---|---|---|---|
| H3电影感V2.0 | ref2va | 0.3 – 0.5 | 参考竞争场景压到 0.3 以下。 |
| Minimax H3真实电影质感V0.1 | base | 0.3 – 0.5 | 电影镜头质感向。 |
| minimax_h3_lms_v1.0_r64 | ref2va | 0.3 – 0.6 | 锐化增强；过冲会出塑料锐化感。 |
| 3d_to_real_detail_slider | fl2va · rank8 | 0.3 – 0.7 | 3D 感 ↔ 真实感平衡滑块。 |

### 武打 / 动作 / 连续性

| LoRA 文件 | 分区归属 | 触发词 | 用途 |
|---|---|---|---|
| wushu_action_h3_lora_v5_3000_fl2va_no-adaln | fl2va | wushu_action | 已去 AdaLN，配 pruned 模型；人体武打 / 功夫动作。 |
| wushu_h3_r2v_v7_2000 | ref2va | wushu_action | 拳脚发力重量感、腰胯旋转、落地稳定。 |
| GunFu 枪战格斗风格 | base | — | 枪战格斗场景风格化。 |
| KungFu-H3 | base | kungfu combat | 竹林 / 霓虹巷战、手持抖动风格化打斗。 |
| H3_Combat_V2 | base | — | 格斗冲击感与物理碰撞。 |
| minimax_h3_motion_adapter_pilot_r16 | base | — | 高速动作帧间跳跃 / 幅度虚高修复，打斗段挂。 |
| Motion_Repair_V2 / Motion_Repair 运动连续性(UFC) | base | — | 运动连续性修复，两条二选一。 |

### 角色 / 头部替换（全 ref2va 线）

| LoRA 文件 | 分区归属 | 触发词 | 用途 |
|---|---|---|---|
| h3_character_swap_pro4500_1000 | ref2va | — | 角色替换 pro 版。 |
| h3_character_swap_v1.5 | ref2va | — | 角色替换 v2。 |
| minimax_h3_character_swap_v1.0_ref2va_r64_gl | ref2va | — | guide 引导角色替换。 |
| minimax_h3_head_swap_v1.0_r32 | base | head_swap | 换头专用。 |

### 运镜 / 风格 / 其他

| LoRA 文件 | 用途 | 强度建议 | 备注 |
|---|---|---|---|
| minimax_h3_orb360_step1500 | ref2va 360° 环绕运镜 | 0.5 – 0.8 | 环绕镜头专用。 |
| Minimax-h3_Singularity_128spect-fro95 | 平移 / 俯仰 / 缩放 / 跟踪运镜 delta | 0.4 – 0.7 | 从 Singularity ref2va v1.3 提取。 |
| minimax_h3_style_transfer_v1.0_r64 | 全局风格迁移 | 0.4 – 0.6 | 内置 baked strength 1.4，必须降权，否则过拟合。 |
| anime_tx 真人转动漫 | 真人转动漫风格 | 0.5 – 0.8 | 风格化转换段使用。 |
| H3_speed_slider_1.1 | 速度滑块 | ±1 滑块 | 正值 fast motion，负值 slow motion。 |
| viggle_animate_dmd_lora_r64 | 配套 Viggle 底座的动作迁移 | 随流程 | 与 Viggle-Animate 底座配套使用。 |
| minimax_h3_open_regenerate_2k_refiner_rank_384 | 二采潜空间修复 | 固定 1.0 | 仅二次采样修复段使用，一采不参与；二采关闭时不生效。 |
| 曝光-亮度-3-3 / MysticXXX_MMH3-V4 | 元数据为恶搞占位信息 | 先小样实测 | 真实意图无法从文件验证，上正片前各出一条 5 秒样片确认。 |

05 SCENARIO PRESETS

## 分场景落地方案（个人推荐搭配）

按你本地已有的模型资产整理的五套组合。每套都是单一蒸馏路线或纯 base 路线，避免叠加冲突；复制后按本地显存微调步数与强度。

PRESET A · 文戏 / 多参考 / 数字人

### 对话特写，质量优先

对应多参考、首尾帧、数字人口播类工作流，优先人物一致性与面部细节。

FL2VA 槽minimax_h3_fl2va_int8_convrot 官方底座兜底

REF2VA 槽DasiwaMinimaxH3_V4_int8 一致性要求极高时换 ref2va_bf16

视频 VAEminimax_h3_video_vae_int8_convrot 换掉 light 预览 VAE

LoRA电影感 0.35 ＋ realism-people 0.7 ＋ facial-closeup 0.7（仅特写段）卸掉 Pika Flex 等蒸馏适配器

采样20 步 · euler（或 res_multistep）· simple · CFG 1 · shift 10/3二采 4 步、denoise 0.30；RelayVSR x4 保留

文戏场景 15–20 步完全够用，无需盲目升 25 步。

复制配置

PRESET B · 无限长视频 / 多段短剧

### 分段续写，平衡速度与稳定

FL2VA 槽minimax_h3_fl2va_int8_convrot

REF2VA 槽日常叙事 Dasiwa V4 ／ 一致性 Cobijada ／ 动作段 Singularity v2

基础 LoRA电影感 0.35 ＋ realism 0.7 ＋ facial 0.7动作段追加 wushu_r2v_v7 ＋ motion_adapter_pilot ＋ Motion Repair

一采20 步 · euler/simple · CFG 1 · shift 10/3段级种子随机；跨段曝光锁定保留

后处理二采 4 步 0.30；RelayVSR x2；清理 widgets 里残留的 turbo 旧 LoRA。

不同集数按场景切换 REF2VA 底座，FL2VA 槽保持官方底座即可。

复制配置

PRESET C · 极速草稿 / 迭代

### 只要快，不要参考图

路线 1FastH3 8step 底座8 步 · res_multistep/simple · shift 10/3；不挂任何加速 LoRA；功能 LoRA 仅电影感 0.3

路线 2HyperFlow Flash 6 步 · euler · CFG 1不挂全量 31B H3 LoRA

路线 3Pika Flex 6 步（ref2va_bf16 底座）lcm ＋ 七值 ManualSigmas · shift 12/3 · 强度 1.0

三条路线互斥，草稿选定一条跑通后再出正式片。

复制配置

PRESET D · 武戏 / 打斗 / 高动态

### 动作幅度大，减少撕裂虚影

底座Minimax-h3_Singularity_ref2va_v2_int8

步数20 步（复杂打斗 25）· euler/simple · CFG 1 · shift 10–12/3

LoRACombat V2 ＋ wushu_r2v_v7 ＋ motion_adapter_pilot运镜段挂 Singularity spect；注意力选 Kitchen 减虚影

赶工预览阶段再单独切 PDD Acc 8 步或 turbo 8 步，正式片回到 20 步。

武戏撕裂优先查动作幅度与帧时长，再调 LoRA 强度。

复制配置

PRESET E · 人物替换 / 动作迁移

### 换脸换动作，保持运镜与节奏

底座minimax_h3_ref2va_viggle_pruned_int8_convrot

采样4 步 · flow shift 3 · 配套 DMD 调度

LoRAviggle_animate_dmd_lora_r64不挂文本类 / 真人写实 LoRA；不加载文本编码器

输入驱动视频 ＋ 一张重绘帧；运动、机位与时长沿用原片。

这是蒸馏微调底座，步数再多会过锐化，不要加步。

复制配置

06 SIGMA & SAMPLING

## Sigma 曲线与采样要点

自定义 Sigma 曲线只属于多步 base 调度；蒸馏路线用训练时固定的阶梯，硬套曲线会破采样。

### 蒸馏路线：用内置阶梯

FastH3 使用 DMD rungs `[999, 874, 749, 624, 500, 375, 250, 125]`；Pika Flex 使用七值 `1000/750/500/250/100/40/0`；DMAD / PDMD 走各自 4 / 8 步训练网格。

这类路线不要再填 15 步自定义 Sigma，也不要改步数。

### base / SFT：才用自定义曲线

只有官方 base 与第三方 SFT 底座跑 15–20 步自由调度时，才适用渐进采样 Sigma 曲线：日常通用走均衡版，高动态 / 动作段走平缓下降版，另留一条原始基线做对照。

曲线取舍的是细节、连续性与抗撕裂，此消彼长，不能只看形状判断好坏。

### Shift 对照

base 与 SFT：`视频 10 / 音频 3`；Pika / DMAD / PDMD：`视频 12 / 音频 2–3`；Viggle-Animate：`flow shift 3`。

CFG 在 H3 蒸馏权重上固定为 1，不要按旧视频模型习惯拉高引导强度。

07 SELF-CHECK

## 现有工作流自查清单

对照本地两个 H3 工作流（多参考数字人版、无限长短剧版）梳理出的高频错配项，逐条排除后再跑正式片。

01

### 双蒸馏叠加

蒸馏 checkpoint（如 FastH3）上又挂了蒸馏适配器（如 Pika Flex / turbo / DMAD LoRA），两条提速路线互相打架。

→ 拆成单一蒸馏路线：要么用蒸馏 checkpoint 不再挂加速 LoRA，要么用 base 底座挂一条加速 LoRA。

02

### REF2VA 槽错填 FL2VA 蒸馏权重

参考生视频时 REF2VA 槽放了只具备文生 / 首尾帧能力的 FL2VA 蒸馏模型，参考权重缺失后回落到 FL2VA 槽，参考一致性受损。

→ REF2VA 槽放 ref2va 底座（官方 ref2va_bf16 或对应 ref2va 微调），FL2VA 槽放 fl2va 底座。

03

### 步数 / 采样器与路线不匹配

FastH3 应 8 步 res_multistep/simple，Pika 应 6 步 lcm/ManualSigmas；若统一用 er_sde/beta 与随手填的步数，两边都不贴合训练阶梯。

→ 先定底座路线，再按路线表配步数、采样器、调度器与 sigma 表。

04

### 出片挂了 lite 预览 VAE

轻量 light VAE 解码快但画质仅供预览；正式出片仍挂它会损失细节与色彩。

→ 出片换回标准 video VAE；lite VAE 只留作快速迭代预览。

05

### 旧加速 LoRA 状态残留

节点 widgets 里残留未启用的 turbo 蒸馏 LoRA 文件，误勾选后会变成第三条叠加路线。

→ 清理未启用槽位的旧文件名，保存前确认每个加速槽位只对应当前路线。

06

### LoRA 分区错配

fl2va 训练的 LoRA 挂在 ref2va 权重上（反之亦然），增益打折甚至引入干扰。

→ 选型先看分区归属：角色替换类走 ref2va，真人写实类多为 fl2va，不确定时小样对照。

本页模型名称、文件名与 LoRA 强度均来自本地权重元数据、ComfyUI 官方教程、各蒸馏模型发布说明与社区工作流汇总；第三方 SFT 微调底座（Dasiwa / Cobijada / Singularity）无公开官方采样卡，所列 20 步为沿用 H3 base 契约，首次使用请保留基线对照。本站不托管模型文件，模型名称与许可归各自项目所有。
