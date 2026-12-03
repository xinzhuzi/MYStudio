# 证据档:四件老账的现状(1125 查实,全部对过源码/引擎/实物)

> 本档只放**查到的事实和复现命令**,不放方案。方案在 `../design.md`,需求在 `../prd.md`。
> 行号都是 1125 09:00–09:40 读到的现值(HEAD `dd496411`)。改过代码后行号会漂,以函数名为准。

## 0. 一句话结论

| 件 | 现状 | 还要不要动代码 |
|---|---|---|
| ① App 内「重出本镜」丢参考 | 判据把「竖幅全身单人立绘」判成裁不出单姿 → 丢槽;丢槽后本次生成不再采用手写提示词。第一章 14/19 镜中招,全库 68% 角色图中招 | 要 |
| ② 画布分镜磁贴缩略图不显示 | 两个独立毛病:上传名与载荷名不一致(磁贴恒空);同名覆盖的标志放错位置(按原名取图恒取到最早那张,副本无限堆) | 要 |
| ③ B 腿双 store 水合修复 | **已提交、已装机、测试全过**;账面上的「已改好没提交」已过时 | 不要,只登记 |
| ④ 第一章视频段 | 数据侧 19/19 就绪;但首帧还在被另一会话修改;App 批量路不修脸 | 不要改代码,要发车方案 |

---

## 1. ① App 内「重出本镜」会丢参考图

### 1.1 链路(文件:`apps/frontend/components/panels/studio/image-workflow/run-image-workflow-node-generation.ts`)

| 行 | 做什么 |
|---|---|
| 288–299 | `shot.promptOverride` 非空 = 逐字采用为本次提示词(跳过自动生成) |
| 369–385 | 取槽位图(`mapping.slots`,每个槽一个 `imageUrl`)并解析成 dataURL |
| 405–419 | 逐槽调 `cropSlotReferenceToSinglePose`;返回 `null` = **丢槽**,只写一条 warn 日志 `storyboard-slot-pose-crop-failed`,界面无提示 |
| 424–441 | 只要有槽被丢:重建指令,并把本次提示词**整体换成重建结果**(:433)。手写提示词在此被弃用,没有任何提示 |
| 442–478 | 全部槽丢光:走零槽文生图 |

补充事实:

- App 内**没有任何写入 `promptOverride` 的入口**。全前端非测试代码里这个字段只有两处:类型定义 `apps/frontend/types/studio-storyboard-types.ts:206` 和上面的读点 `:288`。目前只有离线脚本能写它。
- 槽位映射(`apps/frontend/lib/studio/storyboard-canonical-prompt.ts:315-375`):image_1 = 首位角色(按连续性顺序),否则场景;image_2 = 场景优先,否则次角色;image_3 = 上一帧,否则次角色;道具永不入图。只有角色槽会被裁,场景和上一帧原样入图。
- 节点选的图可以不是资产主图(`:141-150` `resolveManagedReferenceUrl` 直读节点选中的 URL 优先),所以「把某个镜的参考节点改指另一张图」是设计支持的做法。

### 1.2 判据缺陷(文件:`apps/frontend/components/panels/studio/image-workflow/storyboard-slot-crop.ts`)

| 行 | 逻辑 |
|---|---|
| 97–165 | `singlePoseCropRectVertical`:沿竖向逐行探「有没有内容」,取最上面那个连续内容块;:161 块高占整图 **>92%** 就当作「不是多视图卡里的一格」,返回空 |
| 169–215 | `isSinglePoseFullFrame`:返回空之后的兜底,要求「中心竖线 + 中心横线」的非背景占用 **>85%**(:211)才当整幅单人保留 |
| 232–235 | 两个都不满足 = 返回 `null` = 丢槽 |

为什么必然丢:全身立绘是窄长条,中心竖线几乎占满,中心横线只穿过腰身那一小段,占用比落在 0.5–0.8,过不了 85%。横幅走同一套(`singlePoseCropRect`,:24-92),区别是横幅的块宽在 8%–92% 之间就按块裁出人物保留,不会掉进兜底——所以只有「竖幅且人物占满高度」这一种最常见的图出事。

### 1.3 实测表(复刻 App 判据)

脚本:`slot_crop_replica.py`(同目录)。先跑自检,再跑表:

```bash
cd /Users/zhengbingjin/Project/Github/MYStudio
S=.trellis/tasks/archive/2026-12/11-25-ch001-closeout-regen-thumb-video/research/slot_crop_replica.py
python3 -I -B $S --selfcheck            # 预期:自检 31/31 通过,退出码 0
python3 -I -B $S                        # 现行判法;预期末行「19 镜里 14 镜的参考图会被 App 丢槽」
python3 -I -B $S --rule final           # 最终判法;预期末行「19 镜里 0 镜…」
python3 -I -B $S --library              # 现行判法全库;预期「丢槽 1273 张」
python3 -I -B $S --library --rule final # 最终判法全库;预期「丢槽 259 张」
```

`--rule` 三档:`current` 照抄现行源码;`new` 是中间版(只多「首块占高 >92% 即保留」);`final` 是定稿判法(见 `../design.md` §3.1)。**代码实现之后,前端真实行为必须与 `--rule final` 的表对得上;对不上以源码为准,回来修这份复刻件。**

复刻与浏览器的差别:缩放滤波用 PIL LANCZOS 代替浏览器平滑;只读 r/g/b 不看 alpha(与源码一致)。小数会有出入,结论不受影响。

**第一章 19 镜现挂参考,逐槽判定(1125 实跑):**

| 参考图 | 尺寸 | 首块占比 | 内容块数 | 十字占用 | App 现判据 |
|---|---|---|---|---|---|
| 独孤剑尘 人物海报(2026-11-23) | 1536×2048 | 0.922 | 1 | 0.732 | **丢槽** |
| 晏燎 练气期正视图 v1 | 2048×2706 | 0.988 | 2 | 0.611 | **丢槽** |
| 管事 人物图(2026-10-25) | 2048×2710 | 1.000 | 1 | 0.859 | 整图保留(只高出门槛 0.009) |
| 钱掌柜(2026-10-13) | 1548×2048 | 0.717 | 1 | 0.658 | 裁首格保留 |
| 太一宗弟子 | 1548×2048 | 0.746 | 1 | 0.450 | 裁首格保留 |
| 监工赵四·赵四 袍旧版(2026-10-21) | 1248×832 | 0.305 | 7 | 0.570 | 裁首格保留 |
| 铁山 | 1614×975 | 0.289 | 5 | 0.495 | 裁首格保留 |
| 小杂役 | 1536×1024 | 0.221 | 4 | 0.150 | 裁首格保留 |

逐镜:S01/S02/S05/S06/S07 参考保住;**S03/S04/S08/S09/S10/S11/S12/S13/S14/S15/S16/S17/S18/S19 共 14 镜丢独孤**,其中 **S11/S12/S13/S14/S15 同时丢晏燎**。

**全资产库普查(三套判法对比,1125 实跑):**

| 判法 | 整图保留 | 裁首格保留 | 丢槽(修后=拒发) |
|---|---|---|---|
| 现行 | 153 | 448 | **1273**(68%) |
| 最终判法(见 `../design.md` §3.1) | 1167 | 448 | **259**(13.8%) |

现行判法下被丢的 1273 张里,932 张整图只有 1 个内容块(= 整张就是一个人)。

**最终判法下仍被拒发的 259 张是什么(1125 查实):**

- 按文件名标记分:无标记 254 张(竖幅 238、横幅 14、方图 2;其中 213 张是 1024×1536 的早期老图),多格卡标记 5 张(三视图 ×2、表情差分 ×2、设定卡 ×1)。
- 看图员抽看 4 张无标记的(`上官风_8b8d9271`、`东门琴_f9b46531`、`乔鉴琦_647cda47`、`何璃_0a967e2e`):**全部是单人、全身、带场景或纹理背景的立绘**(战场废墟、书斋道具、水墨晕染),没有分隔线、格子、文字。所以这批不是「图坏了」,而是「背景不是纯色,探不出内容块」。
- 为什么探不出(像素剖面):四角取背景色时只要有一个角被物体占住就全盘失效(`晏燎_元婴期_三视图_v1.png` 左下角是深色物体,四角 RGB 为 (239,234,225)/(235,230,220)/(64,65,69)/(233,233,233));画面顶上有个小物件就被当成「第一格太小」(`东门琴` 第一段只有 8 行,占 1.6%);背景是场景时整条线乱跳(`上官风` 有 6 段)。
- **试过但不采用的一条路**:按「有没有横贯整幅的空白带」区分单人图和多视图卡。实测不成立——`独孤剑尘_设定卡_全卡_2026年11月23日.png` 的版式里没有任何一条横贯整幅的空白线,按这条会被当成单人图整张放行(=1116 第六病理「整卡入参考」)。结论:背景不纯、探不出内容块的图,不能靠廉价像素规则与设定卡区分,只能拒发。
- 勘误:委托看图时我把 `严烟_5713b20b.png` 写成 `…20a.png`,看图员指出后已核实是我笔误,盘上只有 b。

**新保留的图里有没有混进多视图卡(风险 K1,规划时抽看)**:`slot_crop_replica.py --sample-newly-kept 12 --out <目录>`(固定种子 20261125)从「现行判法丢槽、最终判法整图保留」的 1014 张里按内容块数分层抽 12 张(1 块 936 张抽 6、2 块 49 张抽 3、3 块及以上 29 张抽 3),拼成总览图请看图员逐格看。名单:陶竹嫣_256d29ae、严极_ecbc8664、宋远行_09dafa01、曾瑶倩_34411c19、王一笔_4f8c7d83、夹谷佳花_262c50d6、凤画风_fbf44d89、王锋军_b76d1de5、曹深帝_864079c3、尤皇_bb0dc026、盛慧玉_ace81439、李萱_fd271849。**结论:12 张全部是同一人物的单一形象(11 张全身、1 张半身特写),没有一张多视图卡、设定卡或格子图,也没有多角色同框;背景全部不是纯色(7 张带场景、5 张水墨纹理)。**这是 12/1014 的抽样结论,不是全量结论;算法数出的「2 块、3 块」对应的是法器、光环、飘散碎片这类非人物元素。

**库里没有可用的「单人图/设定卡」标记:** `assets.db` 里 role 1815 行,`images[]` 带文件路径的只有 62 条(分布在 13 个角色),写了持久 `kind` 的只有 4 条;分类靠文件名标记(`apps/frontend/lib/studio/asset-image-kind.ts:15-22`、`:281-296`、`:304-308`),而 `_正视图_`、`_人物图_` 与真多视图卡同归「人物多视图」型。能靠文件名标记直接判定的只有新做的少数图(晏燎、独孤剑尘两家),早期老图都是「名字_哈希」没有标记。

**App 自己的日志(装机版诊断日志,`~/Library/Application Support/漫影工作室/logs/diagnostics/diagnostics-*.jsonl`,覆盖 2026-11-16 至 11-24):**

| 事件 | 次数 | 按日 |
|---|---|---|
| `storyboard-slot-pose-crop-failed`(裁不出单姿而丢槽) | 86 | 11-16:63、11-17:3、11-18:17、11-19:3 |
| `storyboard-slot-reconciliation`(槽位对账记录) | 246 | 11-16 至 11-21 |
| `storyboard-slot-dropped`(按规则不入图的参考,如道具、超额角色) | 538 | 11-16 至 11-21 |

丢槽按参考图计:独孤剑尘 33、晏燎 32、管事 15、钱掌柜 3、太一宗弟子 3——与复刻表的受害者一致。11-21 之后没有这类事件,因为那以后的出图都是离线直投引擎、不经 App。

### 1.4 定稿实际用的参考图(读 19 张定稿 PNG 内嵌的请求块,1125 实跑)

| 镜 | image_1 | image_2 | image_3 |
|---|---|---|---|
| S01、S02 | 监工赵四·赵四 袍旧版 | 青盐鞭 | — |
| S03、S04 | 独孤 人物海报 | 青盐鞭 | — |
| S05 | 铁山 | 铁山 | — |
| S06、S07 | 铁山 | 掌柜 | — |
| S08、S10、S16、S19 | 独孤 人物海报 | 独孤 人物海报 | — |
| S09 | **独孤 人物多视图·背面单格** | 管事 人物图 | — |
| S11 | 独孤 人物海报 | 管事 人物图 | 晏燎 正视图·垫底版 |
| S12 | **独孤 人物多视图·背面单格** | 晏燎 正视图·垫底版 | — |
| S13、S14、S15 | **独孤 人物多视图·背面单格** | 管事 人物图 | 晏燎 正视图·垫底版 |
| S17 | 独孤 人物海报 | 青盐鞭 | — |
| S18 | 独孤 人物海报 | 太一宗弟子 | — |

要点:

- **5 个背身镜(S09/S12/S13/S14/S15)用的是「背面单格」,不是海报**。App 里这 5 镜的独孤参考节点指向的是海报——代码修好以后对这 5 镜点重出,带进去的仍是正面海报,与「背身」提示词相抵。
- 背面单格 = 从资产库「独孤剑尘_人物多视图_2026年11月23日.png」按透明间隙切出的背面格(生成脚本 `.zcode/workflow-drafts/e8-backref.py`,git 忽略目录)。现在**只在引擎输入目录**有(`独孤剑尘_人物多视图_背面_2026年11月23日.png`),本地资产库和 chapter-001 目录都没有。1125 从引擎取回核对:465×1145、RGB、424607 字节、sha256 前 16 位 `82f38fd0510f3b77`;现行判法丢槽(首块 0.939、十字 0.842),最终判法整图保留。
- 晏燎参考用的是**垫底版**(`晏燎_练气期_正视图_垫底.png`,生成脚本 `.zcode/workflow-drafts/e11-yanliao.py:138-142`:把透明像素按 (48,48) 处的不透明底色填平),同样只在引擎输入目录。App 里晏燎节点指向未垫底的原图 `晏燎_练气期_正视图_v1.png`。
- **晏燎垫底版不能给 App 用**(1125 核实):原图只有最外圈 3.5% 是透明的,透明处底下存的 RGB 是黑色,其余本来就是白底((48,48) = (253,250,245));垫底版与原图只差这一圈边色。但在 App 的判法下,垫底版的首个内容块只占高度 9.8%(灰白长袍与白底颜色太近,身体被当成背景),新旧判法都会把它裁成最上面一条窄条;原图在 App 里透明像素按 (0,0,0) 读,人物从头到脚连续(首块 0.988),能正确整张保留。所以晏燎的节点保持指原图,垫底版不入库(用户 1125 裁决)。
- App 传输参考图时不重新编码:`apps/frontend/lib/studio/image-workflow-references.ts:8-29` 只把 `project-file://`、`local-image://` 读成 base64,dataURL 原样透传。所以 App 内重出 S11–S15 时,引擎看到的晏燎参考图比定稿时多一圈黑色透明边(不到画面 4%)。

复现内嵌请求的读法:PNG 的 `tEXt`/`zTXt`/`iTXt` 块里键为 `prompt` 的 JSON,逐节点读 `inputs.image*`。定稿盘上路径 = 项目根 `/Users/zhengbingjin/Project/IP/MA` + `shot.mediaRef.path` 去掉 `project-file://<项目id>/` 前缀。

### 1.5 App 重出会送的参考组合 vs 定稿实发的参考组合(1125 实算)

算法:左边按 App 的槽位规则算(`storyboard-canonical-prompt.ts:315-375`:image_1 = 首位角色否则场景,image_2 = 场景优先否则次角色,image_3 = 上一帧否则次角色;道具永不入图);右边逐字读定稿内嵌请求的节点 10/11/12。

| 镜 | App 会送 | 定稿实发 | 差在哪 |
|---|---|---|---|
| S01、S02 | 赵四 | 赵四、青盐鞭 | App 不送道具 |
| S03 | 独孤·海报、场景、小杂役 | 独孤·海报、青盐鞭 | App 送场景和次角色,不送道具 |
| S04 | 独孤·海报、赵四、小杂役 | 独孤·海报、青盐鞭 | 同上 |
| S05 | 铁山 | 铁山、铁山 | 定稿用了同图双槽 |
| S06、S07 | 铁山、钱掌柜 | 铁山、钱掌柜 | **一致** |
| S08、S10、S16、S19 | 独孤·海报 | 独孤·海报、独孤·海报 | 定稿用了同图双槽 |
| S09 | 独孤·海报、管事 | 独孤·背面单格、管事 | 独孤该指背面单格 |
| S11 | 独孤·海报、管事、晏燎·正视图 | 独孤·海报、管事、晏燎·垫底版 | 晏燎只差一圈透明边 |
| S12 | 独孤·海报、晏燎·正视图 | 独孤·背面单格、晏燎·垫底版 | 独孤该指背面单格;晏燎同上 |
| S13、S14、S15 | 管事、晏燎·正视图、独孤·海报 | 独孤·背面单格、管事、晏燎·垫底版 | 独孤该指背面单格;顺序不同(App 按连续性顺序管事在前,定稿把独孤调到了第一槽) |
| S17 | 独孤·海报、赵四 | 独孤·海报、青盐鞭 | App 送次角色,不送道具 |
| S18 | 独孤·海报、太一宗弟子 | 独孤·海报、太一宗弟子 | **一致** |

**结论:逐槽顺序完全相同的只有 3 镜(S06、S07、S18),其余 16 镜不同。**原因不是缺陷:App 的槽位规则是 1116 定下的(主角、场景、次角色,道具走文字);定稿是在更早的请求件上手工调过槽位出来的(道具放第二槽、同图双槽、独孤调到第一槽)。

所以本任务对「对齐」的口径是**按角色核对**:每个角色参考节点指向的图 = 定稿给这个角色用的图。这样 19 镜都能对上(独孤 5 处改指背面单格之后;晏燎 5 处是已知例外)。要让 App 原样重放定稿的参考组合,是另一个功能,不在本任务范围。

---

## 2. ② 画布分镜磁贴缩略图不显示

### 2.1 毛病 A:上传名与载荷名不一致(磁贴恒空)

| 环节 | 位置 | 文件名 |
|---|---|---|
| 上传 | `apps/frontend/lib/comfyui/storyboard/storyboard-overview-comfy.ts:16-20` `shotPreviewName`;`storyboard-overview-sync.ts:60-90` `uploadShotPreviews`(:151 保鲜链触发) | `my-shot-<镜id>.jpg` |
| 生产路径载荷 | `apps/frontend/components/panels/comfyui/comfy-canvas/stage-payload-map.ts:68-70` `safePreviewName`,:165 磁贴 `preview` 用它 | `manying-shot-<镜id>.jpg` |
| 回落路径载荷 | `apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts:350` `buildStageNodePayloadFromState` | `my-shot-<镜id>.jpg` |
| 走哪条路 | `ComfyCanvasStudio.tsx:309-313`、`:438-442`;`comfy-canvas-open-workflow.ts:121-124`(有节点模型就走生产映射器) | 实际走生产路径 |
| 画布取图 | `apps/backend/comfyui/my_nodes/web/stage-canvas.js:42-63`、:197:按 `tile.preview` 请求 `/view?filename=<名>&type=input`,404 重试 3 次后留 `#序号` 占位 | — |

- `storyboard-pipeline-comfy.ts:125` 的注释写着两处「禁两处漂移」,实际漂了。`stage-payload-map.ts:225` 虽然转出口了 `shotPreviewName`,磁贴却没用它。
- 引擎实况(1125 09:1x,`GET http://192.168.0.101:17000/object_info/LoadImage`):输入目录 1298 个可选文件里 `manying-shot-<镜id>.jpg` **0 个**;`my-shot-…` 共 338 个,全是第一章的。
- 引擎真正的输入目录是 `E:\IP\漫影工作室\comfyui\ComfyUI\input`(引擎家外层那个 `comfyui\input` 只有 6 个文件,不是它读的)。1125 实数:共 1352 个文件;`my-shot-` 开头 338 个(303.9MB),其中带序号副本 **299 个(164.7MB)**;按用途 `h3` 前缀 48 个、磁贴 290 个。

### 2.2 毛病 B:同名覆盖的标志放错位置(按原名取图恒取到最早那张)

- 我方:`apps/backend/comfyui/uploads.py:40-54` 组 multipart,只有 `image` 一个字段,`overwrite=true` 放在**网址参数**里(`/upload/image?overwrite=true`)。
- 引擎(ComfyUI 0.46.2,`E:\IP\漫影工作室\comfyui\ComfyUI\server.py`):

  ```python
  468:        def store_image_upload(post, image_save_function=None):
  470:            image = post.get("image")
  471:            overwrite = post.get("overwrite")          # 只读表单字段
  ...
  494:                if overwrite is not None and (overwrite == "true" or overwrite == "1"):
  495:                    pass
  496:                else:
  497:                    i = 1
  498:                    while os.path.exists(filepath):
  499:                        if compare_image_hash(filepath, image): …去重…
  502:                        filename = f"{split[0]} ({i}){split[1]}"
  503:                        filepath = os.path.join(full_output_folder, filename)
  504:                        i += 1
  ```

  `post = await request.post()` 是表单体。网址参数它不读,所以每次内容不同就落一个 `名字 (序号).jpg`。
- 引擎实况:`my-shot-sb-chapter-001-001 (1).jpg` … `(17).jpg`;`my-shot-h3-sb-chapter-001-008 (1)…(3).jpg`。
- 假成功:`apps/backend/image_gen/server.py:1058-1060` 无条件回 `{"accepted": True, "name": <引擎实际返回的名>}`;前端 `apps/frontend/lib/comfyui/comfy/comfy-sidecar-bridge.ts:961-977` 只取 `accepted`,丢掉 `name`;调用方 `storyboard-overview-sync.ts:64`、`:104` 与 `comfy-canvas-open-workflow.ts:177-181` 都当「请求名已落地」。
- 受害面:画布直开单镜视频工作流的首帧 `my-shot-h3-<镜id>.jpg`(`comfy-canvas-open-workflow.ts:177`)——镜图重出后再打开,节点读到的还是最早那张;MyShot 节点预览(`shot-node.js:127-136`)同理。证据截图:`/Users/zhengbingjin/Project/IP/MA/workflow-images/chapter-001/_v3-wip/_panel-bug-evidence/`(1124 01:36–01:43)。

重取引擎源码的办法(中文路径走 scp 脚本,别手敲转义):写一个带 UTF-8 BOM 的 `.ps1`(路径直接写中文字面量),scp 到 `E:/IP/tmp/`,`powershell -NoProfile -ExecutionPolicy Bypass -File E:\IP\tmp\<名>.ps1`,结果写 `E:\IP\tmp\*.txt` 再 scp 取回,用完删两端临时件。1125 用过的两个文件 `f1_read_upload.ps1/.txt` 已删(远端 `left=0`)。

### 2.3 不受影响的上传通道(不要误改)

- 视频发车通道 `apps/backend/comfyui/execute.py:115-148` `_upload_image`:不带 overwrite,会落带序号副本,但**用引擎返回的实际文件名**注入工作流,所以首帧不会拿错。副作用只是输入目录堆文件(卫生问题,不在本任务范围)。
- 图片线:`apps/backend/engines/image_engine/qwen21.py:501`、`qwen21_sheet.py:470`、`:551`、`comfyui_bridge.py:479` 都用随机文件名,并用返回名。

### 2.4 既有测试

- `apps/backend/comfyui/tests/test_uploads.py:47-63` 钉的是网址参数形态(`assert "overwrite=true" in captured["url"]`),:81-97 钉完整网址。修的时候网址参数要留着(兼容旧引擎),表单字段是加法。
- `apps/frontend/components/panels/comfyui/comfy-canvas/stage-payload-map.test.ts`(1125 04:59 6/6)没有钉 preview 名。
- `apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.test.ts:91` 钉 `my-shot-`;`storyboard-overview-sync.test.ts:66-92`、`storyboard-overview-comfy.test.ts:24-34` 钉 `my-shot-`。

---

## 3. ③ B 腿双 store 水合修复(已毕,在册勿重做)

- 提交:`24189f5d`(2026-11-23 12:51,「1123 打包发车前 A1 脏树门——他链在途件快照」),改了 4 个文件:`stores/studio/storyboard-batch-session-store.ts`(+32)、`…batch-session-store.test.ts`(+56)、`storyboard-h3-video-session-store.ts`(+11)、`…h3-video-session-store.test.ts`(+115)。代码注释自称「1121 分镜锚修 B腿」。
- 修了什么:`storyboard-batch-session-store.ts:119-140` 的 `merge` 认得旧格式信封(记录裸放在顶层),并把 `running` 一律归一成 `interrupted`;H3 视频 store 同款(`storyboard-h3-video-session-store.ts:118-125`)。
- 测试(1125 09:09 实跑,`apps/` 下 `npm test -- storyboard-batch-session-store storyboard-h3-video-session-store`):2 个文件 14 条全过(6 + 8)。
- 装机:`/Applications/漫影工作室.app` 的 `app.asar`(2026-11-25 06:42)里 `/out/renderer/assets/studio-DFDzaWJk.js` 的 `merge` 函数就是新逻辑(解包读到的原文:`sanitizeStoryboardBatchSession(persistedState?.session !== void 0 ? persistedState.session : persistedState)` + `status: "interrupted"`)。
- 归属:原始登记在已归档任务 `.trellis/tasks/archive/2026-11/11-20-toonflow-binding-phase1/prd.md`;记忆档 `poller-four-leaks-1121.md` 里那句「候令修」已过时。

---

## 4. ④ 第一章视频段

### 4.1 数据就绪度(1125 09:1x 读 `store/studio-workflow/chapters/chapter-001/storyboards-*.json`)

- 19/19 镜 `mediaRef.kind = image` 且路径在盘;时长全部 ≤ 15s(S19 恰好 15.0s),合计 191.7s;`ttsJob.status = completed` 19/19。
- 引擎(`http://192.168.0.101:17000`):ComfyUI 0.46.2,RTX PRO 4000 23.9G;09:16 队列 running 0 / pending 0。
- 路由:`apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.ts:386-389` `autoRecipeForStoryboards`——任一镜 >15s 才走分段,否则全走 `my-h3-sancai-i2v`。本章 19 镜全部路由 `my-h3-sancai-i2v`。

### 4.2 线路事实

- `my-h3-sancai-i2v`(`apps/frontend/lib/comfyui/h3/h3-workflow-recipes.ts:172-189`):首帧锚定的三采链,拆两发——段A 一二采、段B 三采(ReCaVSR),档位只有 `960p`,终档 3840×2220。
- **App 批量路不修脸**:`apps/frontend/lib/comfyui/h3/h3-shot-video-workflow.ts:553-557`、`:713-718` 把修脸臂 25 个节点整臂摘除(注释:「App 两段式暂不开放修脸」);`faceRefine` 开关只在分段(multiseg)组装器里生效(`h3-multiseg-video-workflow.ts:116-120`)。
- API 模板 `apps/frontend/lib/comfyui/h3/templates/h3-three-stage-template.api.json` 节点 `5011 H3FaceTrackCrop` 的选脸锚是写死的 `select=closest_to_xy, X=1920, Y=900, frame_index=170`——这是 1118 给第二章那一镜定的值,对第一章任何一镜都不成立。要修脸得逐镜给锚,是另一件工程。
- 入口:分镜面板批量出片(动作 `generate-videos`)与镜级「重生成视频(H3)」(`runStoryboardH3ShotVideo`,`use-storyboard-h3-video-batch.ts:395-411`,缺省档位 `960p`)。

### 4.3 没就绪的

- **首帧还在动**:`.trellis/tasks/11-16-storyboard-canonical-line/prd.md` 1125 09:16 写着「S13 入库版带三条已知偏差…晏燎的手已于 09:15 局部修好」「S12/S13/S15 背囊顶上仍是两根缠布卷,候用户定」。
- 我 1125 早晨报过的出入:S09 剑包在左肩后;S11/S12 构图与旧稿左右相反;S15 管事手臂朝屋内挥。
- 19 条存量视频候选是 11-16 用旧图出的单段直出片(i2v-31),全部要重出。
- 11-23 的发车前盘点(`/Users/zhengbingjin/Project/IP/MA/workflow-images/chapter-001/_v3-wip/_notes/第一章视频段就绪盘点.md`)列的 8 条缺口,1125 逐条对现状:①S01 定稿落链——已闭(19 镜都有定稿);②16 镜产图与定稿——已闭;③`单镜.json` 未提交——已闭(`86dc829d`,工作区干净);④修脸档位表——按正典不修脸,不需要(D7);⑤4K 路径——已闭(三采 4K 内置);⑥旁白三镜音频政策——**已核实闭合**:批量派发的政策由台词现算(`use-storyboard-h3-video-batch.ts:304/346/358` 调 `dialogueAudioPolicy(shot.lines)`;`h3-shot-prompt.ts:68-70`:有角色台词=full,否则=ambient),旁白镜没有角色台词,自然落 ambient,与存盘里的 `h3AudioPolicy=ambient` 一致;⑦时长——已闭;⑧引擎就绪——已闭。

### 4.4 耗时口径(历史实测,不是本次实测;报的时候要带这句)

- 冷跑:5 秒镜约 7 分钟;15 秒镜 GPU 工作约 14.8 分钟(段A 13.5 分钟 + 段B 76 秒 @2K;三采 4K 档 15 秒镜 159 秒)。
- 批量连跑从第二镜起免装载费,估砍半。
- 19 镜合计 191.7 秒画面,量级是**数小时级 GPU 独占**,期间不能让别的任务插队。

### 4.5 相关用户裁定(记忆档原文位置见 `../prd.md`「决策」)

- ≤15s 走三采单镜、i2v-31 禁做批量缺省(1116)。
- 一采二采三采默认都走,「我说修脸才走四采」(1123)。
- 发车前三查:新提示词先出首帧、发车前目检、产物内容锚定(1108)。
- 视觉验收判定权在用户(1119);成片验收要做叙事层自查(1027)。

---

## 5. 影响面(GitNexus `impact`,1125 10:4x;索引落后 HEAD 3 个提交,落后的是部署脚本,与下列符号无关)

| 符号 | 判定 | 直接调用方 | 说明 |
|---|---|---|---|
| `cropSlotReferenceToSinglePose`(`storyboard-slot-crop.ts:220`) | LOW,波及 4 | 1 处:`run-image-workflow-node-generation.ts:405` | 另 3 处是测试里的同名桩。文本检索复核:非测试代码只有这一处调用 |
| `upload_reference`(`apps/backend/comfyui/uploads.py:30`) | **HIGH**,波及 4 | 1 处:`image_gen/server.py` 的 `_comfy` 路由分发 | HIGH 来自调用链经 HTTP 处理器扇出(`do_GET`/`do_POST`/`do_DELETE`)。实际只在 `/comfy/bridge/reference` 一个路由里调用(`server.py:1059`);前端消费方三处:`storyboard-overview-sync.ts:64`、`:104`,`comfy-canvas-open-workflow.ts:180`(都经 `comfy-sidecar-bridge.ts:961-977` 的 `uploadBridgeReference`) |
| `mapProductionFlowNodesToStagePayloads`(`stage-payload-map.ts:73`) | LOW,波及 7 | 3 处:`ComfyCanvasStudio.tsx:309`、`:438` 的 `buildPayloads`,`comfy-canvas-open-workflow.ts:123` | — |
| `buildStoryboardCanonicalTransportInput`(`storyboard-canonical-context.ts:474`) | LOW,波及 4 | 1 处:`run-image-workflow-node-generation.ts:169`、`:425` | 另 3 处是 `run-image-workflow-semantic-gate.test.ts`、`run-image-workflow-character-gate.test.ts` 里的同名桩 |

执行阶段动这些符号之前必须重跑一遍(`impact({target, direction:"upstream"})`),并以当时的结果为准。

## 6. 运行环境事实(1125)

- 引擎:Win `http://192.168.0.101:17000`,ComfyUI **0.46.2**,RTX PRO 4000 Blackwell 23.9G;Mac 本地引擎也是 0.46.2(`~/Project/IP/漫影工作室/comfyui/ComfyUI/comfyui_version.py`)。两台的 `server.py:471` 都是 `overwrite = post.get("overwrite")`。
- 引擎 0.46.2 与上传、取图有关的路由只有:`POST /upload/image`、`POST /upload/mask`、`GET /view`、`GET /view_metadata/{folder_name}`(`server.py:536/553/599/751`);`app/assets/api/routes.py` 有 `GET /api/assets`、`DELETE /api/assets/{id}`、`POST /api/assets/prune`,删的是资产登记(`delete_asset_reference`),没有「按文件名删输入文件」的路由。
- 引擎上传处理的完整逻辑(`server.py:468-513`):`overwrite` 是表单字段且值为 `true`/`1` 才覆盖;否则目标名已存在时逐个试 `名字 (i).ext`,内容哈希相同则去重不落盘;返回 `{"name", "subfolder", "type"}`。
- sidecar 的错误兜底:`apps/backend/image_gen/server.py:1591-1592`,`EngineOpError` 统一回 HTTP 400、`{"error":{"message","code":"comfy-op-error"}}`。
- `ffprobe` 在 `/opt/homebrew/bin/ffprobe`。
- 视频批量入口文案(`apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts:156-160`):「H3 出片·480P 草稿」「H3 出片·960P 生产」「停止 H3 出片」「导入盘上 H3 片」「H3 存量回流」。
- 测试域:`apps/backend/comfyui/tests` 归 `npm run test:py -- --domain engines`(`apps/build/scripts/run-python-tests.mjs:50-54`)。
- 脚本命名:仓库铁律 5,`apps/build/scripts/` 顶层文件名禁带日期;`apps/build/scripts/campaigns/` 是归档区,日期名合法(`apps/build/scripts/scripts_hygiene.py` 头注)。

### 4.6 2026-11-25 当前 TTS 文件完整性复核

重新读取当前三份 chapter-001 storyboard 分片并逐项解析 `audioRef` 后，S01—S19 共 19 条均为 `ttsMocked=false`、`ttsJob.status=completed`、后端 `qwen-coldstart-multi`。对应 WAV 全部存在，当前 `audioRef.contentSha256` 与文件 SHA256 全部一致（`count=19`, `missing=0`, `sha_mismatch=0`）；`ffprobe` 逐项可读，均为 `pcm_s16le`、24000 Hz、单声道。逐镜文件名、字节数、时长、指纹及复现口径见 [chapter001-tts-media-integrity-20261125.md](../../../../10-27-script-narrative-translation-cure/research/chapter001-tts-media-integrity-20261125.md)。

这项只关闭现有 TTS 文件存在性、指纹一致性、`ttsMocked`/job 元数据和容器可读性核验，不等于音质、发音、台词内容、口型同步、动态排演、成片或生产验收通过；AC10—AC13 仍保持开放。
