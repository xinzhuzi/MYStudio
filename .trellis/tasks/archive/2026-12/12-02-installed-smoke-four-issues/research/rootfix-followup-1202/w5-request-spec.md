# W5 请求规格:素材库角色「人物多视图」i2i 直发本机 sidecar(127.0.0.1:17595)

取证会话 1202;只读取证,零请求、零起应用。所有 path:line 为工作树行号(=HEAD,见 §8)。
装机副本核对结论见 §8;生产日志实证(11-22 独孤剑尘同型实弹)见 §9。

## 0. 一句话结论

`POST http://127.0.0.1:17595/v1/images/generations`,同步接口,响应体里直接带
`data[0].b64_json`(裸 base64 PNG)。不轮询。每张一条请求、串行发 4 条。

## 1. 路由 / 方法 / 请求头

| 项 | 值 | 依据 |
| --- | --- | --- |
| 方法+路由 | `POST /v1/images/generations` | server.py:583(`if path == "/v1/images/generations": self._handle_generate(payload)`;装机同函数体,见 §8) |
| Authorization | `Bearer <令牌>` | server.py:429-434 `_authorized`;令牌=运行中 sidecar 进程 env `MANYING_LOCAL_IMAGE_TOKEN`(server.py:59 `LOCAL_TOKEN_ENV`),按 1128 配方 `ps eww <sidecar pid>` 取,**值不落日志、不回传** |
| Content-Type | `application/json` | image-generation-engine.ts:683-686(前端同款) |
| 替代头 | `X-Manaying-Image-Token: <令牌>`(二选一) | server.py:438-439 |
| Origin | **不要带**(curl 天然不带) | server.py:431-432:带了 `Origin` 而 CORS 不认 → 直接拒 |

无其他必需头。`/health` 不需鉴权(拉起探测用,不必发)。

## 2. 请求体 JSON 模板(装机包生产日志实测键集,§9)

```json
{
  "model": "qwen-image-2-1",
  "prompt": "<指令终稿>",
  "n": 1,
  "stream": false,
  "aspect_ratio": "16:9",
  "resolution": "1K",
  "use_lora": true,
  "base_type": "人物多视图",
  "image_urls": ["data:image/jpeg;base64,...."]
}
```

逐字段来源与本机实际取值(本机=2026-12-02 实读 `mystudio-app-settings.json`,§5):

| 字段 | 来源 | 本机取值 | 服务端怎么吃 |
| --- | --- | --- | --- |
| `model` | asset-type-shot.ts:41 `ASSET_TYPE_SHOT_MODEL="qwen-image-2-1"`;属 LOCAL_IMAGE_MODELS(api-config-provider-helpers.ts:73)→ 恒路由本机 sidecar | `qwen-image-2-1` | resolve_image_model_name → qwen21 引擎(layout `qwen21-viggle`,qwen21.py:56-57,75) |
| `prompt` | i2i 路=`instructionOverride.trim() \|\| profile.i2iInstruction`(asset-type-shot.ts:346-349),`promptPolicy:"raw"`=传输层原样 trim 零追加(ai-sdk-bridge.ts:346-351 normalizeImagePromptForGeneration) | 见 §4 固定指令 | 必须非空字符串,空=400 invalid_prompt(server.py:632-634) |
| `n` / `stream` | ai-sdk-bridge.ts:365 构造器固定 `n:1, stream:false` | `1` / `false` | **服务端忽略**(server.py `_handle_generate` 不读);n>1 不存在多图,一张图=一条请求 |
| `aspect_ratio` | 前端缺省兜底=imageGenerationSettings.defaultAspectRatio(image-generation-engine.ts:248-255 withGlobalImageSizeDefaults) | 本机实读 `"16:9"` | 收下并白名单校验(1:1/16:9/9:16/4:3/3:4);但 **1121 起引擎 P4 边锚不再拿 aspect 串当画幅判据**(qwen21.py:289-334 `_edge_canvas` 第三出口),真画幅由 `base_type` 型层决定。发 `16:9` 即可 |
| `resolution` | 同上兜底=imageGenerationSettings.defaultResolution | 本机实读 `"1K"`(注意:不是代码缺省 "2K",用户设置是 1K) | 收下(`str(payload.get("resolution") or "1024")`,server.py:647)但 pipeline 的引擎调用字典不含 resolution → **对 qwen21 引擎零作用** |
| `use_lora` | 本机设置 `localImageLoraEnabled=true` 时前端注入(image-generation-engine.ts:577-579) | 本机实读 true → 发 `true` | qwen21 引擎不消费(仅 Krea2;qwen21.py 全文无 use_lora 引用,**no-op**) |
| `base_type` | `TYPE_SHOT_I2I_USE_BASE_TYPE=true`(asset-type-shot.ts:50)→ extraParams.base_type=`engineBaseTypeFor("人物多视图")`="人物多视图"(别名表空,asset-image-kind.ts:106-108) | `"人物多视图"`(zh 名逐字) | **型层注入总开关**:qwen21.py:520-545——6:4011/6:4022 切「全拼档」=型文全拼+型负面 merge+RGBA 跟型(透明底自动激活)+型画幅 1824×1024 路由;指令只写保真段。非法型名由 ComfyUI COMBO 校验拒单 |
| `image_urls` | 参考图数组(见下「参考图怎么带」) | 1 张 | data: 或裸 base64;`http(s)://` 开头的条目**直接跳过**(server.py:656-666);上限 4 张,取前 1 张进旧字段 reference_b64 |
| `negative_prompt` | raw+空负向 → assignIfDefined 跳过(ai-sdk-bridge.ts:375) | **不发该键** | None;i2i 分支显式不传负向(cfg=1,模板无 negative_prompt 绑定,qwen21.py:514 注) |
| `asset_kind` / `upscale_mode` / `manual_width` / `manual_height` | 现工作树前端会带(asset-type-shot.ts:406-410 extraParams;upscale 由 applyLocalImageUpscale 注入);manual_width/height 仅 orientation="landscape" 才加,按型出图调用方不传 → 不发 | **可发可不发——这条路由一律丢弃**:`_handle_generate`(server.py:629-691)只取 model/prompt/aspect_ratio/resolution/negative_prompt/image_urls/use_lora/template/base_type/checkpoint/loras;asset_kind、upscale_mode、manual_width/height 不在其中 → pipeline 形参恒 None。11-22 生产日志 bodyKeys 也没有它们(见 §9) | 丢弃;effective 超分见 §7 |

**参考图怎么带**:放在顶层 `image_urls` 数组(字符串数组),**不是** messages/image_url(chat/completions 那套 image_url 内容只用于云端 chat 形态,本机 sidecar 走 images 端点)。格式与上限(复刻应用行为,apps/frontend/lib/ai/image-transfer.ts):

- JPEG data URL:`data:image/jpeg;base64,<b64>`。
- 最长边 768 起压(超 768 硬门即错),JPEG 质量从 0.86 逐档降到 0.4,**解码后字节严格 < 1,000,000**(:1-5,151-166)。
- 画 canvas 时**白底填充抹 alpha**(:112-114 `fillStyle='#ffffff'; fillRect`)——参考图带透明底会被压成白底,这是应用真实行为。
- 参考图源=素材库主图 `/Users/zhengbingjin/Project/IP/MA/store/assets/files/role/断臂散修/断臂散修;断臂_2026年10月11日.png`(1,578,960 字节,只读取用)→ 按 768/JPEG 缩略后再进 body。
- 自定义协议(asset-file:// 等)应用会先经 studioAssets 桥读成 data: URL 再缩略(image-transfer.ts:53-84);离线脚本直接读本地文件缩略即可,等效。

**不发** `template` / `checkpoint` / `loras`(设定卡 B 线与 Krea2 专用;本路不消费)。

## 3. 响应形状

- **成功 200**:`{"created": <unix 秒>, "data": [{"b64_json": "<裸 base64 PNG>"}]}`(server.py:759;装机同)。b64 **不带** `data:` 前缀;前端补 `data:image/png;base64,`(ai-sdk-bridge.ts:404-410)。3840 级透明 PNG 的 b64 预计 15-25MB——**落文件处理,禁止打终端**。
- **错误**:非 200 状态码 + `{"error": {"message": "...", "code": "..."}, "status": <int>}`(server.py:312-314)。本路相关 code→status:
  - `invalid_prompt` 400(prompt 空/非串)
  - `invalid_local_token` 403(令牌不对)
  - `reference-unsupported` 400(qwen21 支持参考,本路不会命中)
  - `generation-busy` 409(引擎锁 600 秒拿不到,pipeline.py:514-515)
  - `model-not-downloaded` 503 / `bridge-unreachable` 503(引擎没在跑,消息带指路建议,server.py:701-735)
  - `bridge-timeout` 504 / `bridge-blank-output` 502(空片门禁判废;服务端已自动重掷过一次才到这,pipeline.py:518-539)
  - `engine-degraded` 503 / 其余 500 `生成失败: …`
  - 陷阱:`generation-cancelled` 是 **200** 带 error 体(server.py:753)——手工脚本别只看状态码。
- **不需要轮询**:`/v1/images/generations` 同步;轮询契约属于 `/v1/images/sheet-i2i`(设定卡 B 线异步任务,server.py:804-812),与本路无关,勿混淆。

## 4. 指令文本与 4 张候选怎么变

**固定保真指令 `profile.i2iInstruction`(人物多视图)逐字原文**(asset-type-shot.ts:108-110):

> 保持画中人物的面部身份、五官特征、发型、服饰与体型设定不变；同一角色在各视图中面部特征、身形比例、发型、服装与配饰保持一致，表情自然中性。

(69 字。11-22 生产日志该型请求 `promptLen=69`、预览逐字吻合,§9。)

**`instructionOverride` 的作用**(asset-type-shot.ts:274-276、:346-349):非空时**整条替代** profile.i2iInstruction 作终稿发送(raw 纪律不变,会话态不持久化)。素材库 `prompt` 列(主体句)在 i2i 路**根本不消费**(t2i 路才用)——与计划第 2 步一致,发车不等「三处不一致」。

**4 张候选 = 4 条请求,每条一个不同的 `instructionOverride`**(第 4 条可就用原文)。这是唯一的措辞入口;改 `base_type`/参考图都不该动。

**缓存真相(比记忆档更新,亲读引擎码)**:记忆档「同提示词第二次请求 1.2 秒返回缓存里的同一张」是 **t2i 路的坑**——t2i 分支不随机 seed,`seed=None` 时 `instantiate_template` 保留模板快照 seed(comfyui_bridge.py:332-333 `if seed is not None` 才覆写)→ 图完全相同 → ComfyUI 图缓存命中秒回。**i2i 路不同**:qwen21.py:510 `seed = seed if seed is not None else random.randint(1, 2**31 - 1)`(注释「seed 每次随机(fire 铁令)」,在 `if references:` 分支内)→ 每条 i2i 请求 seed 都新随机 → **同提示词同参考也是真重画,不会命中缓存**。sidecar 自身无 prompt 结果缓存(server.py/pipeline.py 生成路径零 cache)。所以 4 条同措辞理论上也出 4 张不同图;但保守起见仍按计划用 4 条不同措辞,不赌随机性。

## 5. 「自动去噪」开关的持久化与只读单键

- **磁盘文件(绝对路径)**:`/Users/zhengbingjin/Library/Application Support/漫影工作室/projects/mystudio-app-settings.json`
  - 链路:zustand persist 键 `"mystudio-app-settings"`(app-settings-store.ts:200)→ fileStorage(`window.fileStorage` IPC `file-storage-get/set`,preload.ts:59-67)→ 主进程 `<dataDir>/<键>.json`(file-storage-ipc.ts:58-67;storage-paths.ts:158-162)。dataDir=「projects」目录(盘上亲见该文件就在那)。
  - 键路径:`state.imageGenerationSettings.autoDenoiseEnabled`(文件顶层就 `state`/`version` 两键,亲验)。
- **只读这一个键(禁整份打印——文件里有服务 API 密钥)**:

```bash
python3 -I -c "import json; d=json.load(open('/Users/zhengbingjin/Library/Application Support/漫影工作室/projects/mystudio-app-settings.json')); print(d['state']['imageGenerationSettings']['autoDenoiseEnabled'])"
```

- **本机 1202 实读值:`True`(开)**。顺手核的同组设置(同一文件,同法单键读):`localImageLoraEnabled=true`、`localImageUpscaleMode=未设(→'自动')`、`localImageBaseType=空`、`defaultAspectRatio="16:9"`、`defaultResolution="1K"`。§2 的取值即由此来。
- 开关的消费点(备查):image-auto-denoise.ts 读 `imageGenerationSettings.autoDenoiseEnabled === true`(计划第 5 步引用的 :125-131);True=处理镜像要做低频去噪+长边帽 2048;False=只压长边。

## 6. 缓存与超时

- **无服务端结果缓存**:同 body 键集没有缓存键一说;唯一「缓存」是 ComfyUI 图缓存,键=整个提交图的逐节点输入值(含 seed)。i2i 路 seed 每请求随机(§4)→ 实际不命中。
- **前端墙钟**:本地渠道 `timeoutMs=LOCAL_IMAGE_SUBMIT_TIMEOUT_MS=1,500,000ms=25 分钟`(image-generator-shared.ts:46;image-generation-engine.ts:694-698 注入)。**11-22 生产日志实测 `timeoutMs: 1500000`**(§9)。手工发用 `curl --max-time 1500` 或放后台落日志。
- **引擎锁**:pipeline.py:514 `_lock.acquire(timeout=600)` → 拿不到=409 `generation-busy`。**4 条串行发,不并发**(锁互斥,并发只是排队还添乱;且发车窗口是用户的生产引擎独占段,计划互斥表 B6)。
- **超时后**:连接断但引擎侧可能仍在跑(服务端没有按连接取消的钩子;取消要走 `/v1/images/cancel` server.py:589-595)→ 超时别立刻重发同一条,先看引擎日志/等锁空闲。

## 7. 型名 / base 标识与放大轨、原片尺寸

- **型名/base 标识**:`人物多视图`(= qi21_bases.json `types[4]`,`zh` 逐字;工作树仓内真源与**装机引擎家副本** `<comfyui家>/daojie-data/qi21_bases.json` 逐字节同构,亲 diff TYPES-IDENTICAL)。型档:aspect_ratio 16:9、megapixels 1.8、`resolution_override=[1824,1024]`、`rgba_default=true`(透明底);型文 positive_text=「左头肩特写+右侧正/纯90度侧/背全身三视图」四幅版式(计划第 4 步要告知用户的点)。
- **role 轨(人物多视图)走放大轨:走。** 机制与计划第 4 步写的不同、结论一致:经 `/v1/images/generations` 时 `upscale_mode`/`asset_kind` 到不了 resolve_upscale(§2 表末行)→ mode 恒「自动」、asset_kind 恒 None → `qi21_upscale_policy.py:15-23`:`return asset_kind not in ("tool", "prop") and type_name != "道具"` → `None not in ("tool","prop")`=True 且 `"人物多视图"!="道具"`=True → **放大开**(qwen21.py:582-585 `guard_upscale_graph(mode="自动" if ctx.get("upscale_mode") is None else …)`;pipeline.py:441 只做同参数预校验)。
- **引擎原片预计多大**:分两种装机态(亲读 qwen21.py 常量链推算,未实弹量):
  - **装机态(本机现包)**:sidecar 的 `_daojie_type_canvas`(qwen21.py:180-203)两候选——env `MYSTUDIO_DAOJIE_DATA`(装机 electron 不注入,engine_manager.py:2765-2773 仅 dev 布局注入;亲查 electron 无此 env)与 `parents[3]/frontend/assets/...`(= `Contents/Resources/frontend/…`,**不存在明文件,json 在 asar 内**,亲查 NO-PLAIN-FILE)→ 返回 None → **fail-open 零动作**:①`apply_ref_safe_canvas`(:219-247)不压幅,生成画幅=引擎节点型画幅路由 6:4022 → 1824×1024(1.868MP,>1.25MP i2i 参考安全档,qwen21.py:191);②`apply_wide_edge_anchor`(:341-)零动作 → 无 3840 恒宽锚、无终格微整 → 出口=Gem② 件内超分链 8.25MP 帽,**≈3830×2155(16:9)**(1118 头注:链对入口画幅无感,恒出 8.25MP,4K 帽)。这正是 1121 注释记录的「装机侧 daojie 数据断层…P4 已拦零动作」状态(qwen21.py:317-319)。**原片尺寸以出图后 sips 实测为准**(计划第 6 步已要求原片尺寸另记一行)。
  - dev 仓布局态(供参照):型画幅可达 → 生成段压回 1472×832(≤1.25MP 防碎格)→ 边锚 8.278MP + lanczos 终格 → 3840×2160。
  - 两态都**大于 1824×1024**,入库前都会被应用处理镜像压到长边 ≤2048(计划第 5 步)。

## 8. 装机包核对(只 grep/摘函数体,未解包 asar)

- `app.asar` sha256 = `3eb1eab85bbc5fa3fd44cfb874940e3ae83c3b3773cc4bf725b4d3615c2a6ac6`(与任务给定一致),mtime 2026-12-02 13:04。
- 装机 backend(`Contents/Resources/backend/`):
  - `image_gen/server.py`:装机 1916 行 vs 工作树 1990 行(整文件不同——工作树是今天 17:01 新提交 dfb248178 的 HEAD,装机是更早打包),但 **`_handle_generate` 与 `_handle_sheet_i2i_create` 两个函数体逐字节一致**(python 摘体对拍 IDENTICAL)。路由行号:装机 `POST /v1/images/generations` 分发 :569、`_handle_generate` :615、成功应答 `data[0].b64_json` :745。
  - `engines/image_engine/qwen21.py`、`comfyui_bridge.py`、`image_gen/pipeline.py`、`comfyui/my_nodes/qi21_upscale_policy.py` 四件装机=工作树**逐字节 SAME**(diff -q)。
  - 引擎家 daojie 数据:`~/Library/Application Support/漫影工作室/comfyui/daojie-data/qi21_bases.json` 在,types[] 与仓内真源一致。
- 装机 asar 内前端串(grep -a):人物多视图 i2iInstruction 逐字串、`instructionOverride`、`image_urls`、`upscale_mode`、`localImageUpscaleMode`、`asset_kind`、`manual_width:1824` 均在 → 当前装机前端含 asset_kind/upscale_mode 注线(与工作树行为一致)。**注意**:11-22 日志 bodyKeys 无它们是当时旧包;勿据旧日志断言现包前端不发这些键(反正服务端丢弃,不影响本规格)。
- git status:本规格涉及 6 件(server.py、asset-type-shot.ts、asset-image-kind.ts、image-generation-engine.ts、ai-sdk-bridge.ts、image-transfer.ts)工作树**当前全净**(他会话今日 17:01 已提交;research-b 记的「server.py 在途 60 行」已落账)。本文行号=工作树=HEAD。

## 9. 生产日志实证(历史人物按型出图 i2i 一条,键集对拍)

`~/Library/Application Support/漫影工作室/logs/diagnostics/diagnostics-2026-11-22.jsonl`,独孤剑尘(d715e3de-…,role 轨)人物多视图按型出图,operationId `asset-type-shot-8ec49d93-183b-469e-b610-6265f5f41bdc`:

- `Asset type shot generation started`:`model=qwen-image-2-1, kind=人物多视图, track=role, route=i2i, baseType=人物多视图`(与 §2/§7 全对上)。
- 同日配对的 `HTTP request started`(endpointFamily=freedom-image):`baseUrlHost=127.0.0.1:17595, POST /v1/images/generations`,`bodyKeys=["aspect_ratio","base_type","image_urls","model","n","prompt","resolution","stream","use_lora"]`,`aspectRatio=16:9, resolution=1K, n=1, stream=false, referenceImageCount=1, timeoutMs=1500000, templateName=provider-extension`,`promptLen=69`(=固定指令原文)。
- 该日志条带 promptPreview/promptHash(截 120 字),**无任何请求头值**;本次取证未抄任何令牌/密钥值。当日装机包较旧(无 asset_kind 等,§8),键集仍与本规格一致——本规格体 = 实测键集 + 可选丢弃键不发。
- 现场态(1202 13:0x 只读):当前 17595 上有一个 python sidecar 在听(PID 21722),属**另一会话的在跑克隆应用**(9333 调试口、克隆 user-data-dir)——**不是用户生产 sidecar,禁向它发请求**;B6 段只在用户生产应用+引擎起好后、且互斥段空窗时发车。

## 10. 没把握的点

1. **装机态引擎原片精确尺寸**(≈3830×2155 vs 3840×2160)是常量链推算(§7),没实弹量;且装机 daojie 数据断层是否真如 1121 注释所述 fail-open,本会话没起引擎验证。出图后以 sips 实测为准,原片尺寸如实记。
2. **每张耗时**没量过(计划已声明估 1-15 分钟;i2i 这条路无本机实测样本)。
3. **4 条候选是否必须改措辞**:机制上 i2i 每请求随机 seed,同措辞也会出不同图;但「随机」是服务端实现细节(`random.randint`),无契约保证,仍按计划 4 条不同措辞(§4),不要并发 4 条同文。
4. **大参考图直发的行为**:按应用缩略纪律(768/JPEG/<1MB)复刻是定案;直发原尺寸 PNG data URL 服务端也会收(超 4 张才截),但那不是应用真实行为,且参考实幅会进 P4 比例门判据(`_b64_image_dims` 取第一张参考实幅)——**照缩略纪律做,别自创**。
5. **base_type 非法值的拒单应答形状**没实测(代码说是 ComfyUI COMBO 校验拒,qwen21.py:531 注);规格内 base_type 恒「人物多视图」逐字,不触发。
6. 装机前端(今日 13:04 包)对人物多视图实际发不带 asset_kind/upscale_mode 未实测(asar 有串但没跑);不影响服务端行为(丢弃)。
7. 现在听 17595 的 sidecar 是他会话克隆的(PID 21722)——**本规格的发车对象是用户生产 sidecar**,令牌、引擎锁、日志都属那一个实例;别把 21722 当目标。
