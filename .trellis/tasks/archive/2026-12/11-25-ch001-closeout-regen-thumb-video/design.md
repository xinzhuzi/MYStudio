# 技术设计:道劫 ch-001 分镜收尾老账四件(1125)

> 配套 `prd.md`(需求与验收)与 `research/evidence-1125.md`(事实与行号)。本档写怎么做、为什么这么做、状态怎么变、怎么回退。
> 行号为 1125 读到的现值(HEAD `dd496411`);改过代码后会漂,以函数名为准。

Covers: R1 R2 R3 R4 R5 R6 R8(R7 只是登记,不需要设计)

## 1. 架构与边界

### 1.1 改什么、不改什么

| 层 | 改 | 不改 |
|---|---|---|
| 前端·分镜生图 | 单姿裁切判据(`storyboard-slot-crop.ts`);丢槽即拒发(`run-image-workflow-node-generation.ts`);删掉丢槽重排的入参与分支(`storyboard-canonical-context.ts`) | 槽位映射规则(image_1/2/3 的选法);语义门、锚词门、血缘门;手写提示词逐字采用 |
| 前端·画布载荷 | 磁贴预览名与上传名共用一个函数(`stage-payload-map.ts`、`storyboard-overview-comfy.ts`) | 上传流程(`storyboard-overview-sync.ts`);画布扩展(`my_nodes/web/stage-canvas.js`) |
| sidecar(Python) | 同名参考上传带表单覆盖字段 + 读回文件名校验(`apps/backend/comfyui/uploads.py`) | `/comfy/bridge/reference` 路由本身(`server.py:1048-1061`,靠统一的 `EngineOpError` 兜底回 400);视频发车通道(`execute.py`) |
| 数据(一次性) | 独孤背面单格入资产库(图库末位追加一张);S09/S12/S13/S14/S15 的独孤参考节点改指它 | 资产主图;晏燎的任何图与节点;分镜行其它字段;手写提示词 |
| 远端(一次性) | 清掉引擎输入目录里 `my-shot-… (序号).jpg` 形态的旧副本 | 引擎代码、插件、基名文件、其它任何输入文件 |
| 运行(一次性) | 第一章 19 镜视频段发车 | 视频工作流文件、模板、配方注册表 |

### 1.2 数据与控制流(改后)

```
App 内点「重出本镜画面」
  └─ runImageWorkflowNodeGeneration
       ├─ 槽位映射(不变)
       ├─ 逐槽:解析成 dataURL → cropSlotReferenceToSinglePose(dataURL, 角色, 读图函数, 节点图名)
       │     ├─ 横幅/竖幅探出合格首格 ───────→ 裁首格
       │     ├─ 首个内容块占高度 >92% ───────→ 整张保留(单人立绘)
       │     ├─ 中心十字占用 >85%(原兜底) ──→ 整张保留
       │     ├─ 文件名标了单人图类型 ────────→ 整张保留
       │     └─ 其余 ───────────────────────→ null
       ├─ 有任何一个槽是 null → 写诊断日志 → 抛错(点名参考图)→ 调用方弹错误提示;不送模型
       └─ 全部槽都有图 → 对账记录 → 送模型(手写提示词逐字采用)

画布分镜磁贴
  保鲜链:缩略图上传为 my-shot-<镜id>.jpg(同名覆盖,后端读回校验)
  画布打开:载荷里磁贴 preview = shotPreviewNameForId(镜id) = 同一个名字 → /view 取到最新那张
```

## 2. 方案比较

### 2.1 ① 丢参考:三版方案(`grill-ledger.md` 有三透镜全文)

| 版 | 判据 | 丢槽后 | 第一章 | 全库拒发面 | 结论 |
|---|---|---|---|---|---|
| 甲·只改后果 | 不动 | 拒发 | 14 镜点重出直接报错 | 1273 张(68%) | 把判据缺陷变成满屏报错 |
| **乙·判据根治 + 拒发(用户 1125 选定)** | 见 §3.1 | 拒发并点名 | 0 镜丢 | 259 张(13.8%),全是探不出的 | 新保留的图有没有「无间隔多视图卡」要抽看(风险节) |
| 丙·判据根治 + 继续 | 同乙 | 照旧丢掉继续出图 | 0 镜丢 | 0 | 自动提示词的镜仍会悄悄少参考,与「界面不许撒谎」冲突 |

判据本身还比较过两条没走的路:

- **看资产类型而不看像素**:不可行。1815 个角色里只有 62 条图库记录带分类信息,正视图与真多视图卡又同归一类。
- **按「有没有横贯整幅的空白带」区分单人图与多视图卡**:实测不成立,独孤的设定卡会被整张放行。详见证据档 1.3。

### 2.2 ② 缩略图:名字统一到哪边、覆盖怎么带

- 名字统一到 `my-shot-`:上传侧、回落构建器、既有测试都是它;引擎里 `manying-shot-<镜id>` 一个文件都没有。反过来统一到 `manying-shot-` 要改上传侧和 6 处测试,还得给引擎补一批文件。
- 覆盖标志:表单字段是必须的(两台引擎都是 0.46.2,只读表单字段);网址参数留着不动,既有测试钉着它,对旧引擎无害。
- 返回名不一致:按 `.trellis/spec/backend/comfyui-integration.md`「Durability and acknowledgements」的口径 fail closed——报错,不回「已接受」。

## 3. 设计细节

### 3.1 单姿裁切判据(R1)

文件:`apps/frontend/components/panels/studio/image-workflow/storyboard-slot-crop.ts`、`apps/frontend/lib/studio/asset-image-kind.ts`。

**判定顺序(最终判法;与 `research/slot_crop_replica.py --rule final` 一一对应):**

| 序 | 条件 | 结果 |
|---|---|---|
| ① | 图片打不开(解码失败或 3 秒超时) | 丢槽(调用方拒发) |
| ② | 横幅或竖幅:探出 8%–92% 的首个连续内容块 | 裁首格(不变) |
| ③ | 竖幅或方图:首个连续内容块占高度 >92% | **整张保留** |
| ④ | 中心十字占用 >85%(原「整幅单内容」兜底) | 整张保留(不变) |
| ⑤ | 文件名带单人图类型标记，且未检出整图纯色 | **整张保留** |
| ⑥ | 其余 | **丢槽(调用方拒发)** |

方图恒不裁格:方图只参与 ③④⑤⑥,命中 ② 的情形按 ⑥ 之后走(即方图探出的「合格首格」不裁)。理由:方形的格子图(表情差分)会被裁成「一排脸」。

**精确替换契约:**

(a) `singlePoseCropRectVertical` 的返回类型从「矩形或 null」改成三态:

```ts
export type SinglePoseVerticalCrop =
  | { kind: "cell"; sx: number; sy: number; sw: number; sh: number }   // 多视图卡里的一格
  | { kind: "spanning" }                                               // 首个内容块占满高度:整张就是一个人
  | null;                                                              // 没有可用内容块
```

函数体内三处改动,其余逐字不动:

- 入参守卫 `fullHeight <= fullWidth` 改为 `fullHeight < fullWidth`(方图也做竖向分析);
- `if (bandRatio < 0.08 || bandRatio > 0.92) return null;` 拆成:`bandRatio > 0.92` → 返回 `{ kind: "spanning" }`;`bandRatio < 0.08 || fullHeight === fullWidth` → 返回 `null`(方图不裁格);
- 末尾返回 `{ kind: "cell", sx: 0, sy, sw: fullWidth, sh }`。

(b) `cropSlotReferenceToSinglePose` 增加第 4 个入参,并按上面的顺序重写判定主体:

```ts
export async function cropSlotReferenceToSinglePose(
  dataUrl: string,
  role: string,
  loadImage: (source: string) => Promise<StoryboardCropImageSource | null> = loadCropSourceImage,
  imageName: string = "",
): Promise<string | null>
```

- 横幅:调 `singlePoseCropRect`(不变);有矩形 → 裁;没有 → 走 (d);
- 竖幅/方图:调 `singlePoseCropRectVertical`;`spanning` → 返回原 dataURL;`cell` → 裁;`null` → 走 (d);
- 方图即便拿到 `cell` 也不裁(函数体里已保证方图不返回 `cell`,这里只是断言不入)。
- 头注(:1-12)与 :228-231 的说明同步改写,写明六步顺序与「方图不裁格」。

(c) 裁格与兜底抽成文件内两个小函数(保持导出面不变):

- `cropToDataUrl(image, rect)`:现 :236-246 的 canvas 裁切;
- `keepWholeOrDrop(image, imageName)` 先判断中心十字占用，再走文件名兜底。命中单人标记时分带读取原尺寸 RGBA，确认整图像素相同时返回 `null`，其余沿用原有兜底。AC1 的复刻读数记录的是 11 月 25 日修复时的盘点。

(d) `apps/frontend/lib/studio/asset-image-kind.ts` 新增并导出一个函数,标记表**复用该文件现有的 `ASSET_IMAGE_NAME_KIND_TABLE`**,取最右标记的规则与 `classifyAssetImageName` 相同:

```ts
/** 整张就是一个主体的图(名字本身说明是单人立绘/人头/海报):分镜参考不裁,直接整张用。
 *  取最右标记(与 classifyAssetImageName 同口径);人物多视图型里的 _正视图_/_人物图_ 也算单人。 */
export function isSinglePoseAssetImageName(name: string): boolean
```

判为单人的最右标记:`_人物海报_`、`_海报_`、`_美宣_`、`_无衣物定妆_`、`_全身定妆_`、`_高清人头_`、`_人脸_`、`_高清大脸_`、`_人脸基准_`、`_正视图_`、`_人物图_`。其余(含 `_三视图_`、`_多视图_`、`_人物多视图_`、`_设定卡_`、`_表情差分_`、无标记)为假。

(e) 调用点 `run-image-workflow-node-generation.ts:405` 改为 `cropSlotReferenceToSinglePose(resolved, slot.role, undefined, imageNameOfSlot(slot.imageUrl))`,其中 `imageNameOfSlot(url)` 取 URL 去查询串、按段百分号解码后的最后一段(`data:` 开头返回空串)。

**为什么是 92% 这个数**:沿用的是源码里原有的界线(`:161` 的 `bandRatio > 0.92` = 「不是多视图卡里的一格」),没有新造阈值。界线那一侧原来是「当作裁不出」,现在改成「当作单人立绘」。

**预期效果(复刻脚本实跑)**:第一章 19 镜丢槽 14 → 0;全库丢槽 1273 → 259。

### 3.2 丢槽即拒发(R3)

文件:`run-image-workflow-node-generation.ts`、`storyboard-canonical-context.ts`。

(a) 逐槽循环里,裁切结果为 `null` 时照旧写一条 warn 日志(`storyboard-slot-pose-crop-failed`),并把 `{ slot: 槽号, title: 槽标题 }` 记进一个数组。

(b) 循环结束后,数组非空就拒发:再写一条 warn 日志(操作号前缀 `storyboard-slot-pose-refused`),然后抛错。错误文案逐字如下(被丢的参考逐个写成「第 N 张参考「标题」」,用顿号连接;例子里丢了第 1、第 3 两张):

```
第 1 张参考「赵四」、第 3 张参考「小杂役」没能确认是单人图(图片打不开、背景不是纯色,或是一张裁不出单人格的多视图卡),已停止出图。请把这张参考换成单人立绘,或换成视图之间留有空隙的多视图设定卡后再试。
```

这个文件的头注写明「不含 toast,由调用方编排」(`:51`),所以拒发只抛错;单发与批量调用方本来就把抛错显示成错误提示/记该镜失败。

(c) 删掉因此走不到的代码:

- `run-image-workflow-node-generation.ts` :421-478(丢槽重建指令、丢槽重排后复跑语义门与锚词门、全槽丢光降级零槽文生图);
- 同文件里 `effectiveSlots`、`rebuiltInstruction`、`rebuiltInjectionBase` 三个变量及其后的引用(改回直接用 `mapping.slots`);`keptUrls`/`keptSourceUrls` 不再需要过滤 `null`;
- 同文件头注与注释里提到「丢槽重排」的句子(:300-303、:365-368、:426-427、:434-440、:500-504)一并改掉;
- `storyboard-canonical-context.ts`:`buildStoryboardCanonicalTransportInput` 去掉第 4 个入参 `dropSlotIndexes`(:478)与 :525-533 的剔除重编号块。

原生零槽镜(只有道具、没有角色与场景的镜)走的 `else` 分支(:524-531)不受影响,原样保留。

(d) 批量里的表现:拒发发生在送模型之前,批量阶梯「原样 → 重试 → 降载」三次都快败,之后进汇总提示,其余镜照跑(没有显卡浪费)。

### 3.3 磁贴预览名单源(R4)

文件:`apps/frontend/lib/comfyui/storyboard/storyboard-overview-comfy.ts`、`apps/frontend/components/panels/comfyui/comfy-canvas/stage-payload-map.ts`。

- `storyboard-overview-comfy.ts` 新增并导出 `shotPreviewNameForId(id: string): string`,函数体是原来的取名两行(`id.replace(/[^A-Za-z0-9._-]+/g, "_")` 拼成 `my-shot-<id>.jpg`);`shotPreviewName`、`shotPreview2Name` 改为调用它(帧 2 的名字仍按原样加 `-k2`)。
- `stage-payload-map.ts`:删除 `safePreviewName`(:68-70);:165 改为 `preview: tile.id ? shotPreviewNameForId(tile.id) : undefined`;导入处(:13)加上 `shotPreviewNameForId`。:225 的转出口保留。
- 结果:生产路径与回落路径的磁贴预览名出自同一个函数,`manying-shot-<镜id>` 这个形态从代码里消失。全仓搜索 `manying-shot-` 应只剩工作流占位名(`manying-shot-h3-placeholder*.jpg`,与镜 id 无关)。

### 3.4 同名覆盖生效与读回校验(R5)

文件:`apps/backend/comfyui/uploads.py`。

(a) multipart 表单体在图片字段之后、结束边界之前增加一个字段:

```
--{boundary}\r\n
Content-Disposition: form-data; name="overwrite"\r\n\r\n
true\r\n
```

网址参数 `?overwrite=true` 保留不动。

(b) 收到引擎应答后增加读回校验:应答里的 `name` 必须等于请求的 `name`,且 `subfolder` 为空;否则抛 `EngineOpError`,文案(逐字):

```
引擎没有按同名覆盖:「{请求名}」实际存成了「{subfolder/}{实际名}」;请确认引擎是 ComfyUI 0.46 及以上后重试
```

(c) 模块头注(:4-8)补一句:覆盖标志必须放表单字段(引擎 0.46.2 的 `server.py:471` 只读表单字段),网址参数只是兼容。

(d) 路由层不用改:`upload_reference` 抛的 `EngineOpError` 由 `server.py:1591-1592` 统一回 HTTP 400(`comfy-op-error`);前端 `uploadBridgeReference`(`comfy-sidecar-bridge.ts:961-977`)对非 2xx 的请求走 catch 回 `null`,三处调用方本来就按「没传上」处理(保鲜链跳过该图,画布直开报「关键帧上传失败」)。

### 3.5 参考节点对齐(R2)

一次性运维脚本:`apps/build/scripts/campaigns/ch001_refnode_align_1125.py`。`--dry`(缺省)只核对与打印;`--go` 才写。

**做四件事:**

1. **取图**:从引擎输入目录取回背面单格(`GET /view?filename=独孤剑尘_人物多视图_背面_2026年11月23日.png&subfolder=&type=input`,Python 里用 `build_opener(ProxyHandler({}))` 绕开本机代理)。校验:PNG 文件头、尺寸 465×1145、sha256 与脚本头注记录的值一致(执行时把全量哈希填进脚本常量;1125 只记到前 16 位 `82f38fd0510f3b77`)。
2. **入资产库**(照抄 App 自己的 `addAssetImage`,`apps/frontend/electron/storage/studio-assets-storage.ts:330-375`):
   - 文件落到 `/Users/zhengbingjin/Project/IP/MA/store/assets/files/role/独孤剑尘/独孤剑尘_人物多视图_背面_2026年11月23日.png`;目标已存在则中止(不覆盖);
   - 缩略图落同构的 `thumbs/` 路径,用 `sips -z 200 200`(同文件 `:321` 的做法;`addAssetImage` 自己不生成缩略图);
   - 资产库 `assets.db` 的「独孤剑尘」行(id `d715e3de-7c22-4a3d-ad6b-3af65b2fd9c9`)的 `images[]` **末位追加**一条 `{"name": "独孤剑尘_人物多视图_背面_2026年11月23日", "filePath": "role/独孤剑尘/独孤剑尘_人物多视图_背面_2026年11月23日.png"}`(不带 `kind`,读路按命名派生为「人物多视图」),并更新 `updatedAt`;
   - 追加在末位的理由:App 给新镜自动挑参考时取图库里第一个带 `_人物图_`/`_正视图_` 的图(`storyboard-asset-references.ts:219-239`);背面单格的名字不带这两个标记,追加在末位不会改变任何自动挑选结果。
3. **改节点**:S09、S12、S13、S14、S15 各自的图工作流里,`source.assetType == "character"` 且标题为「独孤剑尘」的那个参考节点,`imageUrl` 改为 `asset-file://role/<按段百分号编码的路径>`(与现有海报 URL 同一种编码)。只改这一个字段。
4. **核对(按角色)**:逐镜读回。对每一镜里每个角色参考节点,取它指向的图;再读该镜定稿内嵌请求,按文件名认出每个角色用的图;两边按角色比对。预期 19 镜全部对上,其中 S11–S15 的晏燎 5 处是已知例外(节点 = `晏燎_练气期_正视图_v1.png`,定稿用的是只差一圈透明边的垫底版),脚本把她们单列成「已知例外 5」而不是算失败。脚本另外打印一张「App 会送的槽位组合 vs 定稿实发组合」对照表(算法与 1125 的结果见证据档 1.5:只有 S06、S07、S18 逐槽相同)——**只报告,不判对错**,因为那是 App 既有的槽位规则,不在本任务范围。

**防呆(任何一条不过就一项不写):**

- App 正在运行(`ps -axo comm=` 里出现 `漫影工作室.app/Contents/MacOS/漫影工作室`)→ 中止;
- 写库前备份 `assets.db`,写分片前备份该分片(后缀 `.bak-refnode1125-HHMMSS`);
- 写前后各读一次,写前复核目标文件没被别的会话改过(大小与修改时间不变);
- 用临时文件 + 原子替换写分片;读回断言 `images[]` 恰好多一条、5 个节点的 `imageUrl` 逐字等于预期;
- 改前改后各算一次 19 镜的来源指纹(`storyboardSourceFingerprint`),必须完全相同(参考节点不在指纹里),`stale` 仍为假;
- 写日志 JSON 到 `workflow-images/chapter-001/_v3-wip/_notes/refnode-align-1125.json`(改了什么、备份在哪、哈希是多少)。

**不做**:晏燎垫底版不入库、晏燎节点不动(用户 1125 裁决;理由见证据档 1.4)。

### 3.6 引擎旧副本清理(R6)

一次性运维脚本:`apps/build/scripts/campaigns/engine_input_numbered_cleanup_1125.py`。

- `--list`(缺省):读引擎 `object_info/LoadImage` 的文件清单,挑出名字匹配 `^my-shot-.*\(\d+\)\.(jpg|jpeg|png)$` 的条目,打印「数量 / 总字节 / 按用途(h3 前缀、磁贴)分布 / 前 20 个样例 / 基名文件数量」,并把完整清单写到 `apps/output/engine-input-cleanup-1125/numbered-copies.json`。只读。
- `--delete --confirm <数量>`:数量必须等于清单条数才继续。做法:把清单(UTF-8 带 BOM)scp 到 `E:/IP/tmp/`,在 Windows 上用 PowerShell 按**逐个精确文件名**`Remove-Item -LiteralPath`,目录固定 `E:\IP\漫影工作室\comfyui\ComfyUI\input`;删完重读引擎清单断言带序号条目为 0、基名文件数量与删前相同;最后删掉两端的临时文件。
- 防呆:引擎队列必须 0/0(有任务在跑时不删);清单里出现不带序号的基名、或路径分隔符、或 `..` → 中止;不接受通配删除。

引擎没有「按文件名删输入文件」的接口(证据档 §6),所以只能走文件级删除。这是不可逆操作,清单要先给用户过目。

### 3.7 视频段发车(R8)

不改代码。两个只读小脚本 + 用户在 App 里点。

**发车门检查** `apps/build/scripts/campaigns/ch001_video_gate_1125.py`(只读,退出码 0 = 四门全过):

| 门 | 机器检查 | 人做的那一半 |
|---|---|---|
| G1 首帧定稿 | 待发镜均有首帧图，批量模式另核对 S08 视频在盘。检查 `_v3-wip/*/_work` 与 `11-16-storyboard-canonical-line/prd.md` 最近 30 分钟无写入，并要求 `--first-frames-approved`。试发核 S08 人审，批量核其余 18 镜人审。人审须已批准、确认具名角色各只出现一次，图片字节须匹配批准指纹 | 用户看过 19 张首帧点头，在应用工作台「人审」区逐镜点通过 |
| G2 三查 | 打印试发镜(S08)的台词、时长、首帧路径与缩略图;断言首帧宽高比 16:9 | 用户花 10 秒看一眼首帧与内容对不对得上 |
| G3 引擎与窗口 | `/system_stats` 可达;`/queue` running 与 pending 都是 0 | 用户确认接下来这段时间不跑别的 |
| G4 回收路径 | 试发镜当前媒体引用是图(会被生成而不是被「已有视频」跳过);项目目录可写 | — |

**发车与核对:**

1. 试发:〔1126 04:4x 补前置〕S08 须先在应用工作台「人审」区由用户本人点通过(1125 用户令的分镜图人审硬门,主干 `759ab6c3`:未过人审的镜不能出视频,全部出视频入口都拦;换图后须重新人审)。然后用户在 App 分镜面板对 S08 点「重生成视频(H3)」(镜级入口)。完成后跑 `apps/build/scripts/campaigns/ch001_video_postcheck_1125.py --shot 8`:读分镜行,断言媒体引用变成视频、文件在盘,`ffprobe` 时长与目标差 ≤0.1 秒、3840×2220、有音轨;打印三项读数。
2. 用户看 S08 成片(视觉、口型、独孤造型、有无黑边)。认可后才进下一步。
3. 批量:用户认可 S08 试片后，先复跑 `ch001_video_postcheck_1125.py --shot 8`，再跑 `ch001_video_gate_1125.py --shot 9 --first-frames-approved --all-shots --after-pilot`。此时 S08 应为已回库视频，其余 18 张首帧须逐镜通过 App 人审并匹配批准时的图片指纹。四门全过后在 App 分镜面板点「H3 出片·960P 生产」。期间不打包、不部署、不重启 App。完成后跑 `ch001_video_postcheck_1125.py --all`，核对 19/19 镜回库与规格。
4. 用户逐镜看片;成片验收另按叙事层自查走,不在本任务。

**已知会带着走的事实**(不在本任务解决,发车时心里有数):App 批量路不修脸;S12/S16/S19 是旁白镜(音频政策 ambient);晏燎那圈透明边在引擎里是黑边;首帧的已知出入(S09 剑包侧别、S11/S12 构图左右、S15 管事手臂)。

## 4. 状态清单与转移表(state-mind)

### 4.1 参考槽处理(一个槽一个状态;`cropSlotReferenceToSinglePose` 的返回值就是状态)

| 当前状态 | 事件 | 守卫 | 次态 | 动作 |
|---|---|---|---|---|
| 解析前 | 槽位图解析成 dataURL | URL 是受管路径 | 待裁切 | — |
| 解析前 | 解析不出 dataURL | — | 原样入链 | 写 warn `…crop-skipped`(不变) |
| 待裁切 | 角色/道具槽,图片解码成功 | — | 已解码 | — |
| 待裁切 | 解码失败或 3 秒超时 | — | **裁不出** | 返回 null |
| 待裁切 | 场景或上一帧槽 | — | 整张保留 | 原样返回(不变) |
| 已解码 | 横/竖幅探出合格首格 | 8% ≤ 首块 ≤ 92% | 裁首格 | canvas 裁切 |
| 已解码(竖幅/方图) | 首块占高 >92% | — | 整张保留 | 返回原 dataURL |
| 已解码 | 中心十字占用 >85% | — | 整张保留 | 返回原 dataURL |
| 已解码 | 以上都不中,文件名带单人图标记 | — | 整张保留 | 返回原 dataURL |
| 已解码 | 以上都不中 | — | **裁不出** | 返回 null |

**缺失态(设计有、代码无,本任务补上)**:「裁不出」之后原来只有「静默丢槽并重排」一个出口,现在改成「拒发」。

**每个状态的验证**(都在 `implement.md` 的 Task 1、Task 2):
「探出合格首格→裁首格」= 用例「竖幅三视图卡仍裁首格」与原有「横幅多视图卡裁出最左连续内容块」;「首块占高 >92%→整张保留」= 用例「竖幅单人满高(窄)」「方图单人满高」;「十字占用 >85%→整张保留」= 原有用例「竖幅单姿立绘原图保留」;「文件名兜底」= 用例「探不出首格但文件名标了单人图类型」与 `asset-image-kind.test.ts` 的新用例;「裁不出」= 用例「方图三格竖排」「探不出首格且文件名标的是多视图卡」与原有「横幅全背景无法定位单姿=丢槽」「解码失败=丢槽」;「已拒发」= `run-image-workflow-node-generation.test.ts` 里三条改写的用例与「手写提示词在场且有槽被丢」;「可送模型(手写提示词逐字采用)」= 用例「手写提示词在场且参考齐全=逐字采用」;「原生零槽」= 原有用例「分镜参考(纯道具镜)道具不入图」。

### 4.2 一次出图的槽位结果(`runImageWorkflowNodeGeneration` 的分镜分支)

| 当前状态 | 事件 | 守卫 | 次态 | 动作 |
|---|---|---|---|---|
| 装配中 | 全部槽都有图 | 无 null | 可送模型 | 写对账记录 `…slot-reconciliation` |
| 装配中 | 任一槽裁不出 | — | **已拒发** | 每槽写 warn;汇总写 warn `…slot-pose-refused`;抛错点名 |
| 装配中 | 本镜原生零槽(只有道具) | 槽位数 0 | 可送模型(文生图) | 零参考断言(不变) |
| 已拒发 | 调用方收到错误 | — | 单发:界面报错;批量:该镜记一次失败 | 不送模型、不写存盘 |

**被删除的状态**:丢槽后重排再送模型、全槽丢光降级文生图。原因:用户 1125 裁决丢槽一律拒发,这两个态再也到不了;留着会误导后来的人。

### 4.3 同名参考上传(`uploads.upload_reference` → `/comfy/bridge/reference` → 前端)

| 当前状态 | 事件 | 守卫 | 次态 | 动作 |
|---|---|---|---|---|
| 待上传 | base64 非法或为空 | — | 本地报错 | `EngineOpError`(不变) |
| 待上传 | 引擎没启动过 | 无端口且无地址覆写 | 本地报错 | `EngineOpError`(不变) |
| 上传中 | 引擎不可达或拒收 | — | 本地报错 | `EngineOpError`(不变) |
| 上传中 | 应答不是字典或没有 `name` | — | 本地报错 | `EngineOpError`(不变) |
| 上传中 | 应答名 = 请求名且无子目录 | — | **已覆盖** | 回 `accepted: true`(新增:这一条现在才真的成立) |
| 上传中 | 应答名 ≠ 请求名,或带子目录 | — | **本地报错(新增)** | `EngineOpError`「引擎没有按同名覆盖…」→ 路由回 400 → 前端得 `null` |
| 已覆盖 / 本地报错 | 前端收到 | — | 已覆盖:调用方按请求名引用;报错:保鲜链跳过该图 / 画布直开报「关键帧上传失败」 | 不变 |

**缺失态(本任务补上)**:「引擎实际存成了别的名字」。原来它被并进「已覆盖」(假成功)。

### 4.4 画布磁贴(`stage-canvas.js` 逐格取图)

| 当前状态 | 事件 | 守卫 | 次态 | 动作 |
|---|---|---|---|---|
| 未取图 | 载荷里有 preview 名 | — | 取图中 | `/view?filename=<名>&type=input` |
| 取图中 | 404 | 重试 ≤3 次,间隔 2.5 秒 | 占位 `#序号` | 不变(改后不再发生:名字对上了) |
| 取图中 | 200 | — | 已显示 | 画图 |
| 已显示 | 同一镜的定稿换了,保鲜链重传同名 | 后端读回校验通过 | 已显示(新图) | 缓存键是文件名,画布重开或节点重绘时取到新内容 |

**改前的两个坏态**:「名字对不上 → 永远占位」(R4 消除)、「取到的是最早那张」(R5 消除)。

### 4.5 视频镜与发车门

| 当前状态 | 事件 | 守卫 | 次态 | 动作 |
|---|---|---|---|---|
| 未发车 | 门检四门全过 | G1–G4 全 PASS | 可试发 | 门检脚本退出码 0 |
| 未发车 | 任一门不过 | — | 未发车 | 打印哪一门、差什么;退出码 1 |
| 可试发 | 用户点 S08「重生成视频(H3)」 | — | 试发中 | — |
| 试发中 | 出片并回收 | postcheck 三项达标 | 待用户验收 | 打印读数 |
| 试发中 | 失败 / 被打断 | — | 可试发(重试) | App 记失败或 interrupted |
| 待用户验收 | 用户认可 | — | 可批量 | — |
| 待用户验收 | 用户不认可 | — | 未发车 | 记原因,回到方案 |
| 可批量 | 用户点「H3 出片·960P 生产」 | 引擎空闲 | 批量中 | — |
| 批量中 | 全部出片并回收 | 19/19 达标 | 待用户验收(全部) | postcheck `--all` |
| 批量中 | App 被重载 / 被打断 | B 腿修复保证水合归一 | 批量中断(可续跑) | 会话记录为 interrupted |

## 5. 兼容与迁移

- **旧存盘零迁移**:分镜行、图工作流、素材库的字段都不变;只有 5 个参考节点的 `imageUrl` 改值。
- **旧引擎兼容**:网址参数保留;本机两台引擎都是 0.46.2,更老的引擎没有可测的环境(假设 A2)。
- **Windows 端**:同一份代码,装机另令;本任务不部署 Windows。
- **行为变化要让人知道的三处**:①背景不纯的角色图当参考时,App 内重出会报错(原来悄悄丢参考出图);②画布里按基名引用的首帧会跟着最新上传变(原来恒为最早那张);③手写提示词在场时不再有「被弃用」这种结果。

## 6. 取舍

- **92% 界线与 85% 兜底并存**:92% 是「整张就是一个人」的正面判据;85% 兜底留着是为了不动「整幅铺满」那类图的既有结果。两者都真才拒发,拒发面从 68% 降到 13.8%。
- **文件名兜底只认单人图类型**:名字说明是多格卡的,探不出就拒发,不猜是哪一格。
- **拒发点名而不是弹提示后继续**:这个文件的契约是不碰 toast;抛错是它已有的可见通道。
- **删掉走不到的重排代码**:比留着一坨死分支便宜;三条旧测试改写成拒发断言。
- **背面单格入资产库而不是放项目目录**:用户裁决;好处是以后别的章节拍背身镜能直接在资产面板里选。
- **清理走文件级删除**:引擎没有删文件的接口。

## 7. 风险

| # | 风险 | 应对 |
|---|---|---|
| K1 | 新保留的 1014 张图里,如果有无间隔的多视图卡,会整张进参考(1116 第六病理) | 库里的设定卡/多视图都带间隔(448 张能裁出首格是证据)。规划时已分层抽 12 张请看图员看过:0 张多视图卡(证据档 1.3)。执行时若资产库加了新角色图,重抽一次(implement.md Task 5 Step 4b) |
| K2 | 259 张老图当参考会被拒发 | 用户 1125 裁决接受;报错文案说明原因和办法 |
| K3 | 覆盖真正生效后,画布直开的单镜工作流首帧会随重传而变 | 这正是要的;批量发车用的首帧走另一条通道,不受影响 |
| K4 | 晏燎那圈透明边在引擎里是黑边,App 内重出 S11–S15 与定稿有不到 4% 面积的差异 | 实弹时在带晏燎的镜上对一下;有影响再议 |
| K5 | 资产库离线写入与 App 并发 | 脚本要求 App 关闭;写前备份、写后读回 |
| K6 | 批量出片期间 App 被打包/部署重启 | 批量期间不打包、不部署 |
| K7 | `upload_reference` 影响面判 HIGH | 实际只有一个路由调用、三处前端消费;改后跑 `engines` 域全量与三处消费方的测试 |
| K8 | App 内重出送的参考组合与定稿不同(App 规则:道具不送,场景与次角色会送;19 镜里只有 3 镜逐槽相同) | 既有设计,不在本任务范围;逐镜对照表在证据档 1.5。要不要做「重放定稿组合」由用户决定 |

## 8. 回滚

- 代码:五个源文件 + 四个测试文件都是单提交可整体还原的改动;本仓不用 git 写操作回滚,按「精确反向编辑」恢复(提交前工作区留有 diff)。
- 资产库:脚本写前备份 `assets.db`;回滚 = 用备份还原 + 删掉新增的图与缩略图两个文件。
- 分片:脚本写前备份;回滚 = 用 `.bak-refnode1125-*` 还原对应分片。
- 引擎副本:删除不可逆。但它们是缩略图副本,可由 App 打开画布时按基名重新上传得到内容,丢失的只是历史版本。
- 视频:试发镜不满意可对该镜重生成;批量不满意逐镜重出,不动图。
