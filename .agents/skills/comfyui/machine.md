# Your machine

**This file is yours, not the kit's.** It holds the facts about THIS install: where ComfyUI lives, what GPUs
are in the box, how to start the server when it is down. Pre-filled on 2026-09-04 from the local install;
values marked `<todo>` were not verifiable at install time — confirm them on the first real task
(`GET /system_stats`, `GET /object_info`) and rewrite.

## 本仓硬规则(Repo overrides)

> **正本在本节;它优先于 `SKILL.md` 与各卫星件(TASKS / BOOTSTRAP / LAYERS / MODELS / NODE_LIBRARY …)里的通用指令。**
> 那些都是上游件,上游同步按路径覆盖;同步规程恒保留本文件(`.agents/skills/SOURCES.md`「更新方式」),所以本机规则以这里为准。
> `SKILL.md` 顶部的「Repo overrides」是本节的镜像——上游 SKILL.md 自己也要求「先读 machine.md」,所以镜像被覆盖时规则仍然走得到这里。

1. **引擎生命周期归 App。** 引擎由 `apps/backend/comfyui/engine_manager.py` 拉起并监管;会话不自己起、停、杀引擎,也不对它用
   MCP 的 `restart_comfyui` / `start_comfyui` / `stop_comfyui`(`.claude/CLAUDE.md`「多会话 Windows 控制协议」第 3 条同此:
   引擎生命周期归 App 管,会话禁直杀/直启)。要启停就请所有者在 `设置 → 本地配置`(本机引擎)或
   `设置 → 远程配置 → ComfyUI 引擎`(远端引擎)里操作。SKILL.md「Start ComfyUI yourself when it is down」
   与「Session protocol」两节的自启流程在本仓不适用。
2. **工作流禁写引擎家用户区。** `<home>/ComfyUI/user/default/workflows/` 是所有者手动另存区,会话写入恒为零
   (`docs/comfyui-kb/工作流落位规范.md`;机检 `apps/build/scripts/workflow_placement_audit.py`)。自建或跑过的工作流:
   所有者同意入库的进仓库 `apps/backend/comfyui/workflows/<域>/`,同批更新 `docs/comfyui-kb/漫影工作流清单.md`;
   其余进临时区 `~/Downloads/<专项目录>/`。SKILL.md 的「ALWAYS save to user/default/workflows」与「bidirectional bridge」
   一节在本仓按此改道。
3. **生产渲染禁直投引擎端口。** 渲染走 App 自己的投递链;端口以 manifest `engine.port` 现查,没有 `:8188` 缺省;
   只读探活(`GET /system_stats`)不受限。
4. **模板库在引擎 venv 里,不在本技能目录。** 本机没有 templates 克隆、没有 `templates/_quick_index.json`、没有 `blueprints/`,
   `COMFY_TEMPLATES` 未设(2026-12-21 实测)。官方模板在
   `<comfy-home>/venv/lib/python3.12/site-packages/comfyui_workflow_templates_json/templates/`:`index.json` 加每模板一份
   `<name>.json`;要紧凑索引时 `python3 tools/gen_quick_index.py <该目录>`。本套件各文件里出现的 `_quick_index.json`、
   `blueprints/` 砖名、`templates/<name>.json` 都指上游环境的那份克隆。
5. **`seedance` 兄弟技能本仓未装**(`SOURCES.md`「刻意未装」),不要让用户去调用;Seedance 提示词规则在 `MODELS/video-api.md` § Seedance。
6. **本目录是扁平布局**:没有 `docs/`、`shared/`。本套件任何文件里写的 `docs/X.md` 就是本目录的 `X.md`,
   `shared/tools/Y.py` 就是本目录的 `tools/Y.py`,`shared/comfyui/Z` 就是本目录的 `Z`。
7. **易变事实现查**:引擎版本看 `<home>/ComfyUI/comfyui_version.py`,端口看 `<home>/manifest.json` 的 `engine.port`,
   当前生效的远端地址看 `设置 → 远程配置 → ComfyUI 引擎`(规则见下文「Remote-engine and SSH maintenance rule」);
   用 `comfy_client.py` 必须显式给 `COMFY_HOST`。

**被上游同步覆盖后要补回的本机段**(机检红了照此补;`machine.md` 本身不在其中——它恒不被覆盖):

- `SKILL.md`:头部「TASK ROUTING (this repo)」注记、顶部「Repo overrides」块、「Your machine」的触发句、扁平布局说明、
  `seedance` 条目、模板库「On THIS machine」段与三处就地注记(Persistence / 双向桥 / Procedure 第 6 步)。
- `TASKS.md`:模板索引的真实路径、保存去向、`image_z_image_turbo` 模板名。
- `MODELS/video-api.md`:Seedance 段的「`seedance` 技能未装」说明。
- `BOOTSTRAP.md` / `LAYERS.md` / `MODEL_INDEX.md` / `EXAMPLE_WORKFLOWS.md` / `UPDATING.md`:各自的「This repo / In this repo」本机注记。

机检(入库用例,`npm test` 全量也会跑):`cd apps && npm test -- frontend/config/build-scripts.test.ts -t "comfyui skill"`。

## 这台机器的事实

- **ComfyUI**: MYStudio-managed engine (app 漫影工作室; no longer Comfy Desktop — that install at
  `~/Project/ComfyUI` was retired 2026-09-10 and has since been **deleted from disk entirely**
  (09-24 verified: path no longer exists; the old "kept as read-only archive" state is history)).
  Home = **`~/Library/Application Support/漫影工作室/comfyui`** — 2026-10-05 起这条路径经**符号链接门**到达实体:
  经门那层的链接在**父目录** `~/Library/Application Support/漫影工作室`(2026-12-21 实测 `is_symlink=True`,
  realpath = `~/Project/IP/漫影工作室`),`comfyui` 自身不是链接;实体与门指向同一 inode(零拷贝零删除;
  旧路径引用经门一律有效,但做路径比对前须先 realpath 归一,勿拿门路径与实体路径做字符串直比).
  解析顺序另有 `MYSTUDIO_COMFYUI_HOME` 环境变量优先(README「开发态 ComfyUI 引擎」)。 Isolated layout:
  `ComfyUI/` engine source — **版本现查 `<home>/ComfyUI/comfyui_version.py`**(2026-12-21 实测 `0.49.3`,
  torch 2.14.1;本文件 09-21 记的 v0.37.0 是历史值,勿当现状), `venv/` private runtime, `models/`, `workflows/` legacy,
  `manifest.json` config. Engine source & custom_nodes live at `<home>/ComfyUI` — ComfyUI only loads
  custom_nodes from INSIDE the source dir in this layout (manifest.py 09-08 fix), do not drop plugins at
  `<home>/custom_nodes`. API at **`http://127.0.0.1:<port>`** — 端口以装机家 manifest.json 的
  engine.port 现查为准(0929-0930 实弹:17001↔17000 随端口决议顺延漂移,禁抄常量;现查=
  `grep '"port"' <home>/manifest.json`;2026-12-21 实测 17001;engine_manager allocate_port 扫 17000-17999 取首个空闲
  口写回账本). 用 `comfy_client.py` 时必须把 `COMFY_HOST=127.0.0.1:<现查端口>` 显式指过去——
  它内置的缺省 `127.0.0.1:8188` 是本机不存在的口。Engine is spawned on demand by
  `apps/backend/comfyui/engine_manager.py` and does NOT listen while idle — verify with
  `lsof -nP -iTCP:<port> -sTCP:LISTEN`. Launch args from manifest: gpu-only + reserve-vram 16 +
  pytorch-cross-attention (same discipline as the retired Desktop line). Check: `GET /system_stats` -> 200.
- **GPUs**: 1x Apple M4 Max, unified memory 128GB, device `mps`. No CUDA — CUDA-only speedups
  (SageAttention etc.) do not apply.
- **Models installed** (query live, never hardcode): `GET /object_info/UNETLoader`,
  `/object_info/CheckpointLoaderSimple`, `/object_info/CLIPLoader`, `/object_info/VAELoader`.
  Model root: `<home>/models` (manifest `modelsDir`; engine_manager writes `extra_model_paths.yaml`
  pointing there). Two production lines live here (verified on disk 2026-09-10):
  - **Image line = Krea 2 (K2)**: turbo bf16 DiT (`diffusion_models/`) + uncensored (Heretic) 4B TE
    (`text_encoders/qwen3-vl-4b-heretic`) + LoRAs under `loras/Krea2-NSFW`, `loras/Krea2-功能`.
    K2's VAE file is `qwen_image_vae` — it belongs to K2, do not treat as leftover.
    **09-24 退役,权重已删,恢复=外置盘(卷名=真名不入仓,完整路径见本地档案 ~/.zcode/mystudio-local/external-drive-path.txt)/AI/Krea2 按 manifest-retired-0923.jsonl
    从 models/ 下拷回,工作流 JSON 保留存档。**
  - **Video line = MiniMax H3**: BF16 FL2VA DiT + Heretic 32B Q4_K_M GGUF TE + mmproj (same files as the
    retired install) + turbo LoRAs (4step v1.1 + 8step v1.0). Fixed routes: 480P direct (daily),
    960P direct (final), SeedVR2 for 2K upscale (slow — use selectively). Music3 line RETIRED
    (cloud nodes 09-09, weights physically isolated 09-20; the current audio line is YuE2 —
    see docs/comfyui-kb/漫影工作流清单.md `3_声音/Yue2/`).
    **ref2va 10-04 退役,权重已删,恢复=外置盘(卷名=真名不入仓,完整路径见本地档案 ~/.zcode/mystudio-local/external-drive-path.txt)
    /AI/H3/diffusion_models/minimax_h3_ref2va_pruned_bf16.safetensors 拷回,台账=同目录 manifest-retired-1004.jsonl;
    官方本地 R2V 模板(官方本地-R2V-480P-需解冻ref2va.json)因此成缺模型死件(留库未归档)。**
    **1104 终局:Mac 侧 H3 全部模型已清(用户令),本机 H3 线整体退役;现役 H3=Windows RTX Pro 4000
    (SSH `zbj@192.168.1.5`(原 192.168.0.101);端口与引擎版本一律现查——App 的引擎状态/远端口令是唯一真源,
    文档实测:端口 17000、版本 0.46.3(2026-12-09/10 实弹)、1104 时 0.43.0→0.44.0,禁抄常量),
    fl2va/ref2va int8+Pika LoRA+turbo 4step 768p 在位,
    真源清单与 24G 实测结构性约束见 docs/comfyui-kb/分镜H3视频产线.md §三「Windows 24G 实测结构性事实」;
    多采/三采复刻工艺(段间 POST /free 清显存 20752→1200MiB/LTXVSeparateAVLatent 分离存取/
    ×1.5 潜空间爬升 576×320→864×480→1280×704,1296×720 latent 81×45 双奇网格结构性不可达)
    见同文档 §三 三采复刻二轮配方)。**
    **1104 TESSERA 4K 精修链装机(11-04-h3-4k-tessera-chain R2,Windows 引擎)**:custom_nodes 已装
    ComfyUI-Tessera(hashu786/ComfyUI-Tessera,真路径 `E:/IP/漫影工作室/comfyui/ComfyUI/custom_nodes/`,
    9 节点注册实证;引擎随 watchdog 补丁重启已升 0.44.0);LoRA 在位 models/loras/=
    `minimax_h3_lms_v1.0_r64`(细节,双档 0.75/1.0)+`taomate_h3_3step`(3step,实测无加速亦无反升)。
    挂死坑一句话:streamed decode 磁盘 memmap 段在 Windows 长片有挂死面——TESSERA_SCRATCH 恒指 E: 数据盘、
    `tessera_decode_*.raw` 停增 15min 即 interrupt——**改 4K 工作流前必读
    `.trellis/tasks/11-04-h3-4k-tessera-chain/research/tessera-hang-postmortem.md`**(watchdog 补丁 diff 在仓
    `apps/output/h3-4k-tessera-1104/evidence/tessera_watchdog_patch.diff`,插件升级/重装会冲掉须重打);
    机制/1080p 实测账/衔接口径见 docs/comfyui-kb/分镜H3视频产线.md §三「4K 分块精修链」。
- **GUI workflows folder — repo truth, NOT the engine userdata**: production workflow JSON lives in the repo
  at `apps/backend/comfyui/workflows/`, domain-first (`0_分镜/` `1_图片/` `2_视频/` `3_声音/`; per-file ledger =
  `docs/comfyui-kb/漫影工作流清单.md`). The user sees it through the 漫影 app sidebar (read-only merge); the
  engine-home userdata `<home>/ComfyUI/user/default/workflows/` MUST stay at zero workflow files by charter
  (`docs/comfyui-kb/工作流落位规范.md`; 2026-12-21 measured: the folder exists and is empty). Do not create a
  `漫影/` tree there and do not "sync" repo copies into it — earlier revisions of this file described such a tree,
  which contradict the charter and no longer exist.
- **Launch command**: managed by MYStudio — start/restart via the app (engine_manager spawns
  `<home>/venv/bin/python <home>/ComfyUI/main.py --listen 127.0.0.1 --port <manifest engine.port> ...`;
  端口现查 manifest 禁抄常量,见上). A verified
  headless manual relaunch recipe does NOT exist for this engine yet — do not reuse the retired
  Desktop command line. If the engine dies, prefer asking the owner to restart it from the app.
- **Remote-engine and SSH maintenance rule (2026-12-21)**: The Windows address above is a machine note,
  not a universal target. Before engine sync or PyTorch/CUDA maintenance, read the currently effective remote
  URL in `设置 → 远程配置 → ComfyUI 引擎` (`McpRemoteEngineSection`; the `本地配置` tab only hosts the
  local engine's own install/start/model card — it is a different surface). A saved device/favorite is only a
  candidate, not proof that it is selected or reachable. The SSH connection host must match the host in that
  effective URL. If it does not, switch the SSH connection to the matching device before maintenance; never run
  maintenance against whichever SSH host happens to be connected. The settings address accepts a bare
  IP/hostname and fills in `http://` plus port `17000` when omitted; this is input convenience, not
  reachability proof. Test the effective address and preserve any explicitly entered port.
- **Restart discipline**: batch custom-node changes, restart ONCE; engine restarts go through MYStudio.
  After installing new nodes the engine must restart before registration (same as before).
- **Known local quirks**:
  - Apple-Silicon attention patch (SolAttn-MPS) is applied; measured 1.435x end-to-end on H3.
  - Uncensored TE swap is deliberate (image line). Prompting follows long natural-language flows, not tag stacks.
  - Network: PyPI via Tsinghua mirror (large wheels break ≥20MB — use curl from Aliyun with resume);
    HuggingFace via hf-mirror.com (HF_ENDPOINT set; Clash needs no_proxy).
  - Parallel image lines since 09-23 (user verdict): image = K2 **and** Qwen-Image-2.1 (Q2-1)
    share this engine queue-serially — ComfyUI's smart memory management swaps weights between
    runs, which does NOT violate the no-second-model-process rule; video = H3. Repo workflows:
    `1_图片/krea2/` + `1_图片/QwenImage2.1/` (qwen21-t2i / qwen21-edit, engine-openable canvas format).
    **〔Superseded 1004 audit: the "K2 **and** Q2-1" parallel verdict above is dead history —
    K2 retired 09-23/24 (weights deleted, see the Image line note above); current image line =
    Q2-1 ONLY, repo workflows `1_图片/QwenImage2.1/` (17 canvas pieces as of 10-04, count per
    docs/comfyui-kb/漫影工作流清单.md). The queue-serially / smart-memory-swap note still applies
    to Q2-1 base+PE weight swapping.〕**
  - (09-24) Q2-1 daojie i2i workflow `1_图片/QwenImage2.1/2_图生图/qi21-道劫-i2i.json` (4th Q2-1
    piece; generate-and-refine-are-one architecture — image input IS instruction editing, no
    denoise repaint): edit skeleton + nine-type assembly subgraph [40] (directive occupies ①
    layer) + LoRA speed slot bypassed by default (`models/loras/Qwen-Image-2.1-viggle-turbo-
    v0.2.1-6step-lora-r256.safetensors` — 0924 换最新+清旧后唯一在库件;满血联动=[30] 一拨全配,
    开=LoRA 挂链+steps 自动 6,关=自动回 40)**〔Superseded 0929:注入式 LoRA 槽+开关农场架构已被
    三支路+选择件架构取代(direct-40 / viggle / Fun-Acc T8 各自完整支路 + MyQi21SpeedSelect 单点
    懒选择);默认档曾=Fun-Acc 4步(10-02 用户令;**1016turbo 换臂:官方 Turbo 8步 承提首位,
    Fun-Acc 臂退役留盘**),viggle 支路 steps=6、LoRA strength=1.0,见下
    (10-02/10-03 现状) 条〕**; TE-Speed
    slot deliberately NOT in this piece (plugin absent = red node; R26.4 wiring round). Idempotent
    generator `apps/build/scripts/qi21_daojie_i2i_0924.py`; contract = TestI2IContract.
  - **(10-24 current VAE selection, superseding the historical VAE file/device choice below):**
    On this Mac, verified `qi21-bfs-换头.json` node485 and `qi21-道劫-i2i.json` /
    `qi21-edit.json` root node3 (plus the generated i2i API) use `VAELoaderKJ` with
    `texture_fix_vae_for_qwen_image_2.1_bf16.safetensors`, `device=cpu`, `weight_dtype=fp32`.
    Reference encoding and output decoding share this VAE. The `bf16` filename is not runtime dtype;
    MPS+FP32 still distorted (RGB MAE111.6546/255 vs CPU0.9069/255), so keep both CPU and FP32.
    The specific underlying operator remains unknown. This does not change UNet/TE/sampling placement
    or set a rule for other VAEs/t2i/FLUX/H3/SeedVR2. Read the
    [fault evidence and MPS revalidation gate](../../../docs/comfyui-kb/qi21-vae-cpu-fp32.md)
    before choosing this reference-chain VAE; later MPS recovery needs reconstruction and same-seed full-chain checks.
  - (09-23) Q2-1 line weights (bf16, MPS path — int8_convrot is CUDA-only, never on this Mac):
    `diffusion_models/qwen_image_2.1_bf16.safetensors` (14.23GB) + `text_encoders/qwen3vl_8b_bf16.safetensors`
    (17.53GB, CLIPLoader type=qwen_image) + `vae/qwen_image_2.1_vae_bf16.safetensors` (0.68GB) —
    zero file overlap with the K2 triple (Engineer-V1 ≠ qwen3vl_8b; HDR gen-1 VAE ≠ 2.1 RGBA VAE).
  - (09-23) T2I PE (prompt-enhancer) weight = ONE bf16 file `text_encoders/
    qwen3.5_9b_qwen_image_2.1_pe_t2i_bf16.safetensors` (~19GB, self-converted from the full bf16
    original via `apps/build/scripts/qwen21_pe_bf16_convert_0923.py`): the Comfy-Org int8_convrot
    PE loads fine but dies at the first matmul on MPS (`aten::_int_mm` has no MPS kernel).
  - (09-24 勘误:该件已不在本机→**同日恢复完成**) PE-I2I weight `qwen3.5_9b_qwen_image_2.1_pe_i2i_bf16.safetensors`
    (原 18,819,722,392 B, 自转件 via `apps/build/scripts/qwen21_pe_i2i_bf16_convert_0923.py`)
    ——09-24 工作流终局轮实查 text_encoders 无此件(外置盘/Trash/mdfind 均无);在库
    qwen21-edit.json 与 qi21-道劫-i2i.json 同引用该件,PE 开关默认旁路故直写主路不受影响,
    但 PE 开路当前过不了排队验证;**〔Superseded(1004 audit):「默认旁路」系 0929 前旧态——t2i 自
    1001 起 PE 默认开、edit 自 1003 手术起 PE 默认开(三件现值均 PE on);「过不了排队验证」已于
    同日恢复实录解除(见下段「恢复实录」)〕**;恢复=重下原版四分片+重跑转换脚本(三重自证)。
    **恢复实录(0924 pe-i2i-restore)**:重下 `Qwen/Qwen-Image-2.1-PE-I2I` 四分片
    (model-00001..00004,字节+SHA256 双对账绿,证据 ~/Downloads/qwen21-pe-i2i-restore-0924/)
    → 重跑转换三重自证全绿(760 键双射/字节守恒 18,819,722,392 B 精确/抽样逐位)→
    qwen21-edit PE 开路([15] switch=true)真前端过排队完整执行出图 1024²(399s,pid
    179b107a…,改写全文 1084 字符捕获,服务端排队图含恢复件+TextGenerate)→ 外置盘
    `AI/Qwen21/` 备份登记(SHA256 18649cc7…7ea3,manifest-pe-i2i-restore-0924.jsonl);
    PE 路恢复后两工作流(qwen21-edit/qi21-道劫-i2i)PE 开关均可用。
  - (09-24) Q2-1 加速件实况(换最新+清旧终态):loras/ 唯一 viggle 件=**v0.2.1-6step-lora-r256**
    (1,359,147,904 B,SHA256 2a0148f5…28803,卡荐 6 步+卡头 use this one);三件工作流 LoRA 槽预填同件,
    steps 联动一拨全配(开 6/关 40);旧件 v0.1 r64+v0.2 r256 已退役(外置盘 AI/Viggle/retired-0924/
    +manifest-retired-0924.jsonl,回退=拷回);pottokao
    Heretic TE 在 text_encoders/(`qwen3vl_8b_bf16_heretic.safetensors` 17,534,334,584 B,
    SHA256 b1f17ffe…74b1 外置盘已备份;CLIPLoader(qwen_image) 直载+真出图=活,与官方
    qwen3vl_8b 同题同 seed 像素带均差仅 3.96/255);TE-Speed-QwenImage21 插件=Windows
    专属(nodes.pyd PE32+ DLL,macOS import 即败零注册),已清退勿再装。
  - (10-02/10-03) Q2-1 道劫线默认档现状:三件(t2i/i2i/edit)加速区=三支路+选择件(direct-40 /
    viggle / Fun-Acc T8)+MyQi21SpeedSelect 单点懒选择(0929/0930 收装为加速子图);**默认=Fun-Acc
    4步**(2026-10-02 用户令「qi21-道劫-t2i.json 默认是 Fun-Acc 加速,默认就要设置这个」,推翻 0929
    拉齐重放的直出40默认;档序 0=Fun-Acc 4步/1=直出40步/2=viggle)**〔1016turbo 勘正:Fun-Acc 臂
    退役留盘(T8 插件+LoRA 文件均在库),档0 由官方 Turbo 8步 承位——[7028] LoRA avg_rank_178 ×1.0
    直连底模→BasicGuider cfg1→SamplerCustomAdvanced+官方σ表(model_index sample_sigmas 逐字);
    档序 0=Turbo 8步/1=原生出图/2=viggle;edit 默认=Turbo 8步(t2i/i2i 生产默认仍 viggle 零动)〕**;
    viggle 支路 steps=6、LoRA
    strength=1.0(10-02 令);edit 于 10-03 手术切入 Fun-Acc+PE 开;三件 PE 开关现值均 on(t2i 自
    1001 起/edit 自 1003 起)。F3 白图例外=「PE关×FunAcc 组合域」问题,切直出40 即愈(非 Fun-Acc
    本身问题)。档位表真源=`my_nodes/nodes/my_qi21_speed_select.py` SPEED_MODES。
  - (09-21) Engine upgraded past the pre-fill: v0.37.0 at that time (subgraphs + hash-based workflow restore).
    **Superseded 2026-12-21: the engine is now 0.49.3** (read `<home>/ComfyUI/comfyui_version.py`); treat v0.37.0
    below only as the date a feature landed, never as the current version.
  - (09-21) **Subgraph groups MUST carry an `id` field each** (any increasing int): without id only
    `groups[0]` loads, the rest are silently dropped. Cost a full debug round on the 道劫 [90] matrix.
- (09-21) Repo workflows (`apps/backend/comfyui/workflows/`) reach the engine through TWO
  copies that must be synced: repo file (truth) → app
  `/Applications/漫影工作室.app/Contents/Resources/backend/comfyui/workflows/` (install seed).
  The engine-home userdata (`<home>/ComfyUI/user/default/workflows/`) stays ZERO workflow files BY
  CHARTER (`docs/comfyui-kb/工作流落位规范.md`, audit item 2 in
  `apps/build/scripts/workflow_placement_audit.py`) — never rsync repo copies into it. The native
  ComfyUI workflow browser reads ONLY that userdata area, so for the user the MY library opens via the
  漫影 app sidebar (repo: read-only merge through the sidecar `/comfy/workflows`), not via the
  engine's own browser. Pitfall (09-21 incident): after emptying userdata, a still-open ComfyUI
  window keeps its client-persisted tree (persistedWorkflows) AND the engine v2 API kept serving
  empty dir shells — both look like "workflows that can't be opened". Cure: page reload +
  `find <userdata>/workflows -mindepth 1 -type d -empty -delete`.
  - (10-18) 画布提效插件 **AlignLayout = 未装候选**(pixixai/ComfyUI-AlignLayout,GitHub main v1.6.5;人手接线/排版提效:对齐面板 Alt+A、快速连接 F 族、划线断开、连接助手+端口高亮、替换节点 Shift+R,Nodes 2.0 双适配)。速查全表+与生产布局基线的互动铁则=`docs/comfyui-kb/画布提效插件AlignLayout.md`。若装:落位 `<home>/ComfyUI/custom_nodes/`(家根层不加载)+`curated_plugins.json` 补行(license 实查=无 LICENSE 文件→unknown)+重启引擎;生产件坐标/替换仍恒走手术脚本与 layout_check 纪律。
  - (11-24) **comfyui-pcb 已装 = 画布连线 PCB 模式**(vtokic/comfyui-pcb,MIT,纯前端扩展、不注册节点;落位 `<home>/ComfyUI/custom_nodes/comfyui-pcb`,Windows 引擎同规则;登记在 `curated_plugins.json` 与 `engine-sync.json` 两份清单,入口=Mac「设置 → 本地配置 → 引擎 → 生态插件」/ Windows「设置 → 远程配置 → ComfyUI 引擎 → 引擎同步」(子区只在远端引擎生效时显示;1221 起 SSH 连着的主机须是当前生效引擎那台);克隆后须重启引擎才公布)。ComfyUI 设置的 **Link Render Mode** 多出第四项 **PCB**(连线=电路板式直角走线:自动绕开节点、同源的线并排错开、拖动节点松手后自动改道;只改显示,不动工作流数据),**默认已切过去**(首次就绪且连线模式仍是出厂默认值时一次性自动切,隐藏设置 `My.PcbLinkMode.Activated` 置真后不再覆盖)。**我方垫片 `my_nodes/web/my_pcb_link_compat.js` 的作用**:上游有两处在两台机器的前端上失灵,不带垫片=布线无视节点、不随挪节点更新、端口侧车道与同对节点束线静默跳过——① `ComfyUI-MiniMaxH3-Easy` 在画布实例上覆盖 `drawConnections`,遮住上游挂在原型上的每帧钩子 → 垫片在实例层探活并补调 `beginFrame`;② 上游只认旧连线表 `graph._links`,现役前端是 `graph.links` → 垫片只在 PCB 插件算走线的那次调用期间让 `_links` 可见(不挂全局别名)。**已知松手卡顿**:拖动节点松手后有一次整图重算、算完才改道,Windows 引擎实测挪一个节点后的首帧 `单镜` 约 0.5 秒、`一镜到底-分段` 约 0.1 秒、`道劫-t2i` 约 0.01 秒(拖动过程中不卡,此时按曲线画);本次不治。**切回**:在 ComfyUI 设置的 **Link Render Mode** 里随时改回曲线(或直角),随时可再选回 PCB。MiniMaxH3-Easy 自己画的媒体引用虚拟线不经插件,PCB 模式下仍是弯线。排障句柄 `window.__myPcbLinkCompat`(`phase()` / `canvasInfo(canvas)` / `aliasInfo(graph)` / `activation()`)与上游 `window.__pcb.stats()`;验收探针 `apps/build/scripts/comfyui_pcb_link_acceptance_probe.mjs`;全档 `docs/comfyui-kb/定制代码地图.md` §九。**已知限制(1125 裁定接受现状)**:引擎用户设置 `comfy.settings.json` 偶发被进程外清掉 `Comfy.LinkRenderMode`/`My.PcbLinkMode.Activated` 两键(11-24 两台各一次,来源未定谳)——新开页面由垫片一次性自愈切回 PCB,观感不受影响,不追责;排查与裁定全档在本仓 trellis 任务 11-24-comfyui-pcb-link-routing。
  - (09-21) **Node-graph / node knowledge lives IN THIS SKILL DIR (flat layout, files are all here)** —
  user verdict "节点图/node 认知完全没有" was a LOADING failure, not a missing-files failure. Any
  node question: read `NODE_LIBRARY/_INDEX.md` first (per-category map: core/loaders/samplers/
  conditioning-1/2/latent/image-1/2/advanced/video/audio/…, 183 curated entries), the 547-node master
  catalog is `NODE_LIBRARY/_INVENTORY.md`, live I/O truth is ALWAYS `GET /object_info/<NodeType>`.
  Connection mechanics + dual JSON formats + subgraph JSON anatomy: SKILL.md §"Compose a NEW
  workflow" / §"Collapse a stage" — subgraph inner graph = `definitions.subgraphs[]`, exposed params =
  `properties.proxyWidgets`. Writing/modifying a custom node pack: `BUILDING_NODES.md` (widget order ==
  widgets_values order; combo validation rejects unknown values with HTTP 400; IS_CHANGED NaN trick).
  Knowledge baseline of these files = 2026-06-30 / ComfyUI 0.25.1 — this engine is **0.49.3** (2026-12-21 实测;
  旧记 v0.37.0 已过时), so newer
  nodes (FastH3, YuE2 900s, video concatenate, layered image compositing, Generic Loops, subgraph
  blueprints) exist beyond the docs; authoritative reference = docs.comfy.org built-in-nodes index
  (`https://docs.comfy.org/_llms/en/built-in-nodes/nodes.md`, 1059 pages, model/partner groups, has
  `/_llms/zh/` Chinese twin) + the `/changelog` page. Official reusable subgraph bricks:
  Comfy-Org/workflow_templates `blueprints/` (117 files); blueprint distribution mechanism = a
  `subgraphs/` folder inside any custom-node pack, surfaced via `/global_subgraphs` (docs.comfy.org/
  custom-nodes/subgraph_blueprints). **These blueprint bricks are not on this disk** (2026-12-21 实测:
  引擎 venv 里的模板包没有 `blueprints/` 目录,`index.json` 也无对应条目)——需要时按名去上游仓库取。
