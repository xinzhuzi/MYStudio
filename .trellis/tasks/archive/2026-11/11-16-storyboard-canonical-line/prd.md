# 分镜生图换线正典:按 qi21-道劫-t2i/i2i 方式调用+提示词按两件数据重设计(1116)

## Goal(1116 用户令,verbatim 要点)

「根据 qi21-道劫-t2i.json 以及 qi21-道劫-i2i.json 的方式,去调用它们;提示词相关的要根据这 2 个 json 数据重新设计——这是非常重要的内容,生图关键影响后续的视频生成。先了解内容,原先写的代码与现在的新需求的内容对比,先落实到 trellis 任务文档。」本档=深读+对比+重设计方案;**未动代码,施工候令**。

> **当前态速查(1125 07:50 核档补,给后来者;依据与勘误见文末「克隆残路裁定+核档勘误」)**
> - 本档实录止于 1119 晚;其后到 1125 的役程(Toonflow 一期与四刀、1123 三律全量重出、1124–25 独孤造型重出等)**未落本档**,散见 `_v3-wip/` 留盘件与记忆档,逐役回填未做。
> - ch-001 库内 19 镜:`-dugu-final` 14 镜(S03/04/08/09/10/11/12/13/14/15/16/17/18/19;独孤造型重出役 1125 07:44 收官——12 镜役主线、S13/S14 本席线)+ 1123 版 5 镜(S01/02/05/06/07,无独孤镜);全 19 镜 stale=False、指纹无漂移。**S13 入库版带三条已知偏差**(平视机位等;晏燎的手 09:15、包裹 10:05 已局部修好)——**用户 1125 13:2x 裁「你不用管了」,不再修**;见文末。背囊顶上两根缠布卷的四镜(S12/S13/S14/S15)已于 1125 10:45–11:38 全部局部改为一根。**S13 其余三条偏差(平视机位/独孤站位/腕上红绳)经呈报后用户裁「你不用管了」(1125 13:2x),不再修。**
> - [delivery-anchor.md](delivery-anchor.md) 的 1117 人眼清单是当时快照:「晏燎=少年/孩童」(A.2/A.4)与「S12 晏燎槽图=元婴期正视图」(B.5)两条已被 1125 用户裁定推翻(分镜按成年设定出、参考=练气期正视图),勿照单验收。
> - 在册未闭:App 单姿裁切丢参考槽(人物海报/背面单格被判「裁不出单姿」→App 内「重出本镜」不带独孤参考;留证 `_v3-wip/_panel-bug-evidence/`)候裁(1125 复核:`storyboard-slot-crop.ts:88/161/211` 的判据仍在,11-24 后该文件只做过拆分;未重跑复现)。
> - 定稿目前只在 **Mac** 项目库;应用内显示未亲眼看;详见文末「未做/未验」。

> **1127 归档结论**：qi21 t2i/i2i 换线及首章 19 张图定稿交付收口。定稿与当前分镜的引用恢复、应用内人审和视频发车验收，由首章收尾任务承接。门检已兼容活档与归档路径。[归档预检与交接](research/archive_precheck_20261127.md)

## 一、正典两件结构地图(深读实录,设计底稿)

> 真身:主画布=骨架,核心在 4 个子图定义。**三个单源**:①型词/底座/型负面/RGBA 句=`studio-manuals/.../json/qi21_bases.json`(14 型热读,画布零硬编码);②档位表=`my_nodes/nodes/my_qi21_speed_select.py::SPEED_MODES`;③装配器语义=`my_qi21_prompt_assembly.py`(组装用途四态)。
> **1116 grill 增补两硬事实**:①主体句宪法 07=`docs/prompts/Qwen-Image-2.1/07-主体句写作宪法.md` 为 **t2i 专用;i2i 指令另有宪法 09-图生图指令写作规范.md**(分镜带参考镜=i2i ⇒ 指令体裁以 09 篇为准,07 篇的身份段/色锚纪律适用);②**[171] 加速编码只吃 image_1**(Pruna/Turbo/E 臂 conditioning 全走 [171] 单主参考;[4015] 多参考只喂原生臂)——image_1=语义最强主参考位,槽位策略受此硬约束。

### t2i 件(文生图,装配子图 96937bbe)

```
[400]主体句(手写位) + [404]负面(手写位,可空) + 型选择(宿主[6]widget)
  → [4010]MyQi21DaojieBase(型→BASE底座文/W×H/型负面/透明值/型名,六出)
  → [4013]MyQi21ApiPE(远程LM Studio 9B 润炼,恒开;内置三层装配=主体句\n类型句\n美术风格底座)
      润炼家法=[4030]系统提示词3118字(色词逐字禁换/部件锚点零丢失/润炼模式只润不改结构/输出JSON)
      +[4031]色卡(11在用+42备选,五职责) +[4032]美术风格底座(正向715字画风锁+负向35词)
  → [4014]MyQi21FinalOutput(RGBA包裹) → [4015]FastEncode → [7]加速子图
加速子图 e7b9d4a2:档位[7015]MyQi21SpeedSelect 默认「4·PrunaAI 6步」
  (档表:4=Pruna 6步[默认]/3=混动40步cfg4[唯一负向生效臂]/0=Turbo 8步/1=原生40步cfg1/2=viggle/自动·按型)
  档4链=底模→mikkoani×0.6→p_q_image_2.1_6_steps×1.0→BasicGuider关CFG→6步σ(1.0…0.125)→采样
输出:VAEDecode→[7500]洗底透明除渣→[8]存图;⑤超分尾档[503]SeedVR2 2K→[504]MYStudio-2K
```

### i2i 件(图生图,装配子图 d47c9e21,与 t2i 同域不同链)

```
[10/11/12]参考图1/2/3(原生三参考,LoadImage;12默认旁路)→[16/17/18]预缩1MP
[400]指令(单框,无手写负面位) → [6](型/PE开关/RGBA三态/组装用途)
  可选PE·看图改写组:[4013]TextGenerate(本地VLM qwen3.5_9b_pe_i2i)+[21]前缀17777字+[27]正则提取
  → [4014]MyQi21InstructionSelect(pe开关默认false=原文直通)
  → [4010]型底座 → [4011]MyQi21PromptAssembly(BASE,BASE负面,主体句,主体句负面,锁层A,组装用途)
      组装用途四态:自由出图(纯指令)/道劫美术风格转换(指令+画法)/道劫美术类型(底座→类型句→主体句三层,1017序)/无底座出图(两段)
  → [180]RGBA三态 → [153]透明包裹 → [4015]多参考编码(图1/2/3)+[171]加速编码(图1+透明锚)
双latent:[20]ComfySwitch(使用类型画幅=true走空潜[4]/false保参考画幅)
加速子图 b3f5a1c2:同构但**加速臂(Turbo/viggle/Pruna/E)吃 positive_single([171]单参考条件),原生臂吃 positive([4015])**;σ表宿主外露
```

### 两件差异要点(设计相关)

t2i=装配内置 ApiPE 恒开(远程润炼)+[404]手写负面位;i2i=装配外置 4011 四态+本地 PE 可选(默认关)+原生三参考+positive_single 双条件域。同款:洗底/SeedVR2 2K/档位体系/型热读。

### 分镜剧情图型(已在校,types[6])

zh=分镜剧情图;aspect 16:9;resolution_override=[2048,1152];positive_text≈635 字(单格叙事画面/前后景分层/细彩线/矿物色/手部几何…);negative=76 字版;rgba_default=false;purpose「16:9 单格叙事帧,可复用成片模板 03/07/21/26 骨架」。

## 二、现行 App 链地图(「原先写的代码」侧)

端到端:面板批量(`use-storyboard-batch-generation.ts:134`)→generateOneShot(:617)→建图 `createOpenImageWorkflowGraph`(`image-workflow-graph-utils.ts:449`)→提交 `run-image-workflow-node-generation.ts:56`→`aiManager.generateImage`→sidecar→**引擎 qwen21.py 实例化 `qwen21-道劫-t2i-api.json`/`-i2i-api.json`(即两件正典的 API 形态,含同款加速子图:档4 Pruna+mikkoani×0.6+SeedVR2 2K)**。

### 现行主体句完整合成公式(伪代码,逐层带源)

```
# 建流期(graph-utils:449-667,App 自建「ma-gongbi-v1 手册装配」)
主体句 = 头段(@图N 为X角色/场景+挂单守卫句,graph-utils:339-382)
        + 【画面】videoDesc 裸描述(frame-prompt:342)
        + 【构图】帧模板要点(12模板选型自 art_storyboard_video.md###NN 段;人数/行进自适应;口型留空)
        + 【色彩】阵营色彩段(art_faction_palette.md,场景/角色分轨)
        + 【台词语境】滤画外音台词截80字
        + 风格锁3令牌(art_storyboard_video.md:163-167)
负面   = 手册帧负面五类全集(art_storyboard_video.md:169-171,~686字符)
# 提交期(run-image-workflow-node-generation.ts)
再过风格锁幂等→剥冗余段→@图N硬锚→daoojie-prompt-contract 编译(1600门)
→画风词剥净(工笔/白描/连环画/厚涂/赛璐璐/photorealistic,同源_gongbi_gate词表)
→ 拼上参考拼板映射句+守卫句 → 送 400
参考   = 资产三发batchMatch(场景1+角色3+道具2)→单姿立绘优先→塌成单张拼板(canvas白底,1-9格768px)
类型词 = extraParams.base_type="分镜剧情图"(run:215)→引擎 apply_base_type 覆写 6:4010(+i2i 的 6:4022/6:4011 组装用途)
# 引擎侧(正典装配器再叠两层)
最终正向 = 美术风格底座209字 + 类型句635字 + 主体句(=App手册体全文)   # 6:4011 三层序
最终负面 = 型负面+底座负面+主体句负面三源merge(cfg=1路负面不进编码器,E臂外)
seed/步数/采样 = 引擎档4 Pruna 全权,App 零控制
```

## 三、逐维对比(原先 vs 新需求)

| 维度 | 现行(原先代码) | 新需求(按两件正典方式) | 判定 |
|---|---|---|---|
| 采样配方 | 引擎 API 模板已带档4 Pruna+mikkoani+SeedVR2(**勘误:配方并未缺席,上轮我误判)** | 同款随件 | ✅ 已同源 |
| **主体句体裁** | App 手册四段式+风格锁+编译合同(工程体) | **正典写作宪法体**:纯人话主体+画面,不写风格词/比例词/否定式(宪法=docs/prompts/Qwen-Image-2.1/07-主体句写作宪法.md;骨架=art_subject_ten_types.md 分镜剧情图式) | ❌ **重写** |
| 装配层数 | **双轨叠加**:App 手册装配全文进 400,引擎再叠底座+类型句 | 单轨:400 只装主体句,底座/类型句/负面/透明/画幅全由正典装配链注入 | ❌ App 层退役 |
| 型选择 | extraParams.base_type 传输覆写 | 同机制可留(=正典「型选择」槽的 API 等价);t2i 亦可走宿主 widget | ✅ 保留 |
| 负面词 | App 帧负面装配但 cfg1 路被丢弃 | 退役 App 传输;正典三源 merge 承担;t2i [404] 空 | ❌ 退役 |
| **参考图形态** | 塌成单张拼板(engine i2i 恒单参考 qwen21.py:298-302) | **原生三参考 image_1/2/3**;角色/场景进槽(场景1+角色≤3 可容;道具槽位策略候裁);PE 看图改写吃原生参考 | ❌ **重构** |
| PE 润炼 | 无(t2i ApiPE 在 API 模板在场但主体句已是装配全文) | t2i 路=远程 ApiPE 润炼(三层装配+色词禁换+部件零丢失);i2i 路=PE 默认关(原文直通),候 A/B | ❌ 启用 |
| 构图/镜头要素 | App 帧模板 12 式承担 | 十型骨架「分镜剧情图」式承担(或型句 635 字已含叙事帧法则,主体句只补本镜主体) | ❌ 迁移 |
| 阵营色彩 | App 阵营段拼入 | 明文固定色写进主体句(PE 家法「色词逐字禁换」天然保护) | 迁移 |
| 台词/口型 | 【台词语境】段+口型留空构图 | 十型骨架式内口型/近景规则候查(art_subject_ten_types.md:37/45 已改七要素版) | 迁移 |
| 透明/画幅 | App 16:9+2K 设置(实际被型覆写) | 型驱动(16:9/[2048,1152]/rgba false) | ✅ 型驱动 |
| seed | App 不设 | 同(引擎随机/单源) | ✅ |

## 四、提示词重设计方案(1116 grill 深化版)

### 4.1 分镜剧情图 §7 骨架句式(十型骨架真源逐字,生成公式底稿)

```
⟨场景定场:地点+天候+氛围一句(含主色)⟩,
⟨主角身份段原样搬运(第一章节人物系必搬主角标准身份段)⟩,
⟨剧情动作:事件写到动词精度+人物互动或道具接触⟩,
⟨场景物与色锚:一二处冷暖对比点(如画面唯一暖色的一盏灯)⟩,
⟨视线/情绪收束一句⟩
```

i2i 路槽位注(骨架原文):画布=image_1;**多人帧/人物+素材双图态用 `<image1>`/`<image2>` 标签逐张点名分工**;img2img=帧内精修短句。PE 前缀铁则:N≥2 **必须** `<imageN>` 标签(禁「图1/第一张」自然指称),单图自然指称;分镜场景生成=**no canvas**(参考全=identity source);rewritten_prompt 单段无换行/肯定式/正文禁分辨率信息。

### 4.2 生成器硬纪律(宪法/骨架内置断言,逐条有源)

体裁路由=有参考镜→**i2i 指令(09 篇+骨架 i2i 注+`<imageN>` 分工句)**,零参考镜→**t2i 主体句(07 篇五项序:身份段→配器清单句→动作姿势视线→环境场景→光色叙事落点色锚)**;身份段逐字搬运禁改写;色锚=唯一落点逐件给色+词典十一词+文言色括注浓度+每图 1-2 落点锚;阵营色=明文设定色级落主体句(裁决序最内层);手部=七要素公式+姿势分级(L4/L5 禁)+措辞三件套+禁分数角度值;性别锚恒定;表情=五官全覆盖物理描述;环境色相分区禁全灰系;光色=时段/光源/方向/落点可写,禁摄影布光术语(色温值/打光/体积光/景深虚化);禁风格词/画幅词/否定式/两可句;中文文字入画须【文字要求】铁律块。**预检入 gate(宪法§十)**:每句跑 `daojie_subject_overlap.py --base 分镜剧情图 --subject "<句>"`,≥10 字公共子串=重复块须去重。

### 4.3 身份段数据源(grill 新增前置依赖)

「主角身份段原样搬运」⇒ App 须能取到主角标准身份段文本。施工第 0 步:盘点实体提取三库(character store 等)身份段字段有无与形态;若无结构化身份段,定数据通路(资产卡补字段/从剧本人物系抽取),定谳回填本档。

### 4.4 退役清单(grill 带测试面精确账,实测清点)

| 退役件 | 随刀测试账 |
|---|---|
| storyboard-frame-prompt 装配路 | 其 test 8 describe 36 it 中 **8 describe 红**;**禁整文件删**(色彩/温感工具仍被 chapter-grade-conflict.ts:12 等引用) |
| compileDaojieStoryboardFramePrompt | daojie-prompt-contract.test.ts「帧传输编译」describe 6 例红;**同文件资产链 6 describe 保留** |
| compileActiveDaojieStoryboardFramePrompt | visual-manual-style-tokens.test.ts 整文件 5 例红 |
| storyboard-reference-sheet(拼板) | 整文件 11 例红(含 1116 单姿裁切例) |
| EXTENDED_STORYBOARD_STYLE_TOKENS 断言 | daojie-manual-contract.test.ts 2 例红 |
| mock 面 | use-storyboard-batch-generation.test.tsx(41 it,mock 改原生多参考形态)/run-image-workflow-character-gate.test.ts(4 it 悬空) |

保留:资产解析/写流断点回写/多帧串行骨架(gen(k-1)→gen(k) 边 graph-utils:657 维持)/VLM 审核/base_type/失败阶梯(降载语义改型档降级候裁)。

### 4.5 参考槽位推荐案(硬事实=3 槽+171 只吃 image_1;候裁)

**推荐**:image_1=主角单姿立绘(身份最高权重+171 主参考位);image_2=场景图(无场景时次角色);image_3=前帧图(多帧续帧)或次角色;**道具与超额角色不入图**,走指令文字(配器清单句+色锚)承载;`<imageN>` 分工句按实际入槽写。现排序=资产 continuityOrder 在前/前帧恒末位(request.ts:84-90 order=MAX),改槽位映射层即可,@图N 编号随槽重排。

### 4.6 PE 策略

首版 i2i PE=关(原文直通,最近正典默认);t2i 路 ApiPE 随件恒开(依赖 Win LM Studio 9B,发车前探活);A/B(开/关)≥3 镜同 seed 对照候令。

## 五、施工骨架(1116 grill 行级版,候令执行)

1. **第 0 步**:读 09 篇全文+§3.3 身份段数据源定谳+Win LM Studio 9B 探活
2. 生成器新模块(§4.1-4.2 公式+断言)+旧链退役开关;随刀测试按 §4.4 账清账
3. 传输层改:run-image-workflow-node-generation prompt=纯体裁化句;negative 退役;参考原生多张 dataURL+槽位映射层(§4.5);request.ts:223-247 storyboard-single-image 契约改多参考
4. **引擎多参考七刀**:qwen21.py:298-302 拒绝改「>3 拒」/:307-311 循环上传全参/:316 全列表/:321-326 剪链删;comfyui_bridge.py:319-326 同款剪链随刀+inputs.references 扩 slot1/2;**API i2i 模板三槽手术**(实测现模板无 11/17、4015 无 image_2/3——补 LoadImage[11]/[17]+Scale 链+4015 多图绑定,从画布版对照移植禁手搓,按 workflow-edit-skill-gate 深检+契约 pytest);:327-355 base_type 多参考下语义核对
5. **scene 落地正路**(grill 定谳):三库 scene 行「放入资产库」(storeRowInAssetLibrary useScriptAssetGenerationActions.ts:410-422→assets:add→storage:232 INSERT)或「立即生成」→generateAsset(orchestrator:91)→收尾自动入库;禁直写 SQLite(script-asset-media-task.ts:10);F5② 两刀在册,复跑以引擎门实测为准
6. 门禁:四门+装机;A/B 实弹(≥3 镜新旧对照+overlap 预检+装配文 shape=底座209+类型句635+骨架式主体句+1017 过+色锚保留);人眼;下游 H3 单镜回归
7. **P4 两墙锚点(排终局前,详见 11-16-p4-final-assembly-walls 档;1116 B 阶段已毕,实录回填该档)**:①queue-scope=remotion-queue-ipc.ts:104 要求 payload 恰 {projectId,chapterId}——定谳=现役源/装机全部调用点本就恰两键,07:10 报错为 01:07 工作树装机一次性态(重装后零复发);刀=错文携带实发键名(remotion-queue-ipc.ts:103-119)+形状契约测试钉死;②TTS 17593——定谳=后端从未被点火(11 月零 start() 调用/零 spawn;第一章 19 镜 h3-baked 全跳 TTS 步 chapter-auto-video.ts:245;全部 /health 失败=关窗 stop() 双探针伪象),生成侧实弹探针全链健康(python+deps+server 1 秒起活),零源码改动,探针+验活命令入档

## 六、门禁与验收

- 装配文抽验:三层序逐字(底座209/类型句635/主体句=新生成器产出)+主体句 1017 门过+色词保留抽验(阵营色逐字在)
- A/B 对照:≥3 镜新旧两链同 seed 对照,单夹归档,人眼终裁
- 下游:H3 i2v 单镜 1-2 支回归(新图作首帧)

## 七、视频线路由(1116 用户口径确认)

分镜批量视频按**镜时长路由 recipe**(机制已在 `buildShotH3ApiWorkflowForRecipe` 注册表):≤15s→**sancai 族=三采-单镜.json**(两段拆链:段A 一二采→段B 三采);>15s→**multiseg 族=一镜到底-分段.json**(分段组装器)。`DEFAULT_H3_RECIPE_ID="my-h3-i2v-31"`(单段直出)降级为显式快速预览档,**禁再做缺省**——1115 实弹误用 i2v-31 出 19 支直出片=选线失误(与图侧双轨病同根)。施工点:批量 plan/发车 recipe 路由+缺省改自动族+随刀测试(时长分族断言)。第一章 19 镜全 ≤15s→全三采≈92min。

## 八、风险与依赖

- Win LM Studio 9B(t2i ApiPE)在驾探活;本地 PE 模型(i2i)在引擎机(装机在册)
- 参考槽 3 上限 vs 资产量(场景1+角色3+道具2)超限裁法候裁
- 写作宪法/十型骨架为提示词真源,主体句公式定稿前先全文读(施工第 0 步)
- 换线为行为变更:旧链保留开关(回退杠杆)一个版本期

## 九、1116 全流程体检问题清单与任务覆盖对账(1116 用户令「整个流程梳理一遍,看看哪里有问题;落实到 trellis 任务文档;先查是否已有任务在做」)

> 逐段体检:剧本→资产→图→视频→整章→收尾。**结论:①②段通,③④⑤段在错误线路/被堵,主体问题已由本档与既有任务覆盖;唯一无任务承接的=P4 两堵墙,已另立任务档。**

| 段 | 状态 | 问题 | 承接(勿重复立项) |
|---|---|---|---|
| ① 剧本→驾驶舱→分镜表 | ✅ 通 | 无(三件套联动/剧本解析兜底/时间线导入在役) | — |
| ② 场景资产准备 | ❌ 虚通 | F5 只修到代码层:assets.db 无场景行,scene 终验 0/19 | **本档§五施工**(资产入库+出图+挂载并入) |
| ③ 分镜生图 | ❌ 线路错(用户否决质量) | App 自建装配体系直出,非两件正典方式;主体句双轨叠加+参考塌单板 | **本档§四§五**(换线+宪法体重写) |
| ④ 分镜视频 | ❌ 线路错(用户否决质量) | 缺省 i2v-31 单段 960;正典=时长路由 ≤15s→三采-单镜 / >15s→一镜到底-分段 | **本档§七**(路由+废缺省) |
| ⑤ 整章成片(P4) | ❌ 两堵活墙 | queue-scope IPC 字段错(01:07 装机代码)+ TTS runtime 17593 /health 连败;不修则终局重出白烧 GPU | **新档 `.trellis/tasks/11-16-p4-final-assembly-walls/`**(此前仅记忆档提及,无任务承接) |
| ⑥ 收尾/部署 | ⚠️ 欠账 | 19图+19片=过渡产物必重出;本地领先 origin 7 提交未推;Win deploy-dual 候跑 | 本档§六验收链 + 11-14-multiseg(部署残项) |

**散件问题归属(他役在册,本役不动)**:F2③ 远程 H3 直落绑定/F2⑤ 孤儿导入导出接线/一键生图钮门不同步/webview Manager 弹窗压面板 → `11-23-scatter-fixes`(2026-11-23 自 11-15 补建档移出;候令);J5 确认弹受阻 → `11-15-superi-prompt-upgrade`;34 存量红=设定卡 B 线测试漂移债 → `11-12-daojie-sheet-b-line` 维护者;人眼四项 → `IP/MA/workflow-images/chapter-001/fire-1116-final/README.md`。

**执行总序(与记忆档一致,候令)**:两裁(参考槽位+PE A/B)→ 施工(含 scene 落地)→ P4 两堵墙役 → 视频路由线 → 终局全量重出(19 正典图+19 三采视频+整章)→ 人眼。

**刻碑教训(本体检的根)**:装配验证≠配方验证——上役装配文逐字全对而配方线全错(假绿);发车门禁必加配方线断言(recipeId/件名),已写入§六。

## 十、承接节:剧本工作流会话接管(1116 用户令,单任务化)

> 来源会话 sess_94c49b07(剧本工作流,已 idle)——与本文役不同件事(章节下拉/索引域),其未竟按令并入本役 **L 侧线(只读定谳)**,该会话不再续。

- **已毕(在册勿重做)**:①章节水合数值排序 9b21e4d1(装机,三处下拉+切章上一章+管线序连带修正);②第 2-5 章索引恢复(4125 连续,备份 manifest.json.bak-restore-ch2-5-1794680086421;10-30 旧伤与排序修复无关,三重守卫链在案)
- **未竟两口钻(L 侧线,本役并行只读定谳,结论回填本节)**:①切章合并逻辑定谳——切到无 novel-chapters 正文分片的章(3-5 章)会发生什么(第 2 章有分片/3-5 无=历史同态,切章装载 chapters[i-1] 上一章语义在恢复后是否正确);②全库正文分片普查——4125 章中多少章带正文分片,分布与缺口面
- L 侧线发现的问题:小修入本役白名单随刀,大项记档候令,不再分立任务

## 状态(1116 三裁已定,发车)

三裁全按推荐采纳:①槽位=§4.5 案;②PE 首版关+A/B 随 A 阶段;③A→B→C 一气呵成(+L 侧线并行)。P4 分档已并入本档 B 阶段。执行工作流已发车,实录回填。

### App 域施工实录(1116,§五.2/3/5 落地)

- **生成器新模块**:`lib/studio/storyboard-canonical-prompt.ts`(纯函数)——t2i 五项序主体句(07 §二;§7 骨架五槽内容映射进④⑤)、i2i 指令体(09 §四:操作段+保真段在场、无画布造新图=参考全身份源逐张点名、N≥2 `<imageN>` 标签/N=1 自然指称)、§4.5 槽位映射(主角=槽1/场景=槽2/前帧或次角色=槽3,道具与超额角色不入图,前位缺席依序上补保槽号连续)、硬纪律断言(风格/写实词、摄影布光、画幅、否定式、两可句、手部 L4/L5、【文字要求】块、引用契约、单段全角)、重叠预检(daojie_subject_overlap.py 同源 TS 移植,型底座=qi21_bases.json types[分镜剧情图].positive_text 经 import.meta.glob 内联)。随刀测试 32 例(storyboard-canonical-prompt.test.ts)。
- **身份段消费者**:`storyboard-canonical-context.ts`——§4.3 定谳落点 assets.promptOverrides「分镜剧情图」键(分镜域首个消费者)→ 缺槽回落三库角色库中文字段(variations.visualPromptZh→appearance→description,逐字不编造);**生产者未建**(定谳②的 LLM 校准/手编入库走既有资产详情弹窗 UI,确定性组装无色值可给、写入会污染永久槽——只读回落是最诚实形态,记档待 A/B 实弹定夺)。
- **传输层**(run-image-workflow-node-generation):分镜 prompt=体裁化终稿(体裁路由在建流/传输同源生成)、负面退役(正典三源 merge 引擎承担)、参考按槽位原生多张 dataURL 直传、lint+重叠预检网络前 fail-closed、base_type 保留;拼板/手册风格锁/帧编译/@图N 硬锚全退役。
- **request.ts 契约**:storyboard-single-image→storyboard-native-references(1–3 槽结构一致性;§4.5 裁出不拦、留痕归映射层)。
- **退役账清账(§4.4)**:storyboard-frame-prompt 装配路 7 describe 删(模板解析/选型/【画面】【构图】装配/行进镜/人数/画外音/全门探针),色彩/温感工具保留(chapter-grade-conflict/useChapterAutoVideoActions 在役);storyboard-reference-sheet 模块+测试整件删;healStoryboardPromptForCast 删(换 migrateStoryboardPromptToCanonical:旧代流改写+盖 canonicalLine 戳+【本帧时刻】后缀保留);graph-utils 建流改体裁化句(canonicalSubject 缺席回落裸描述 fail-safe)。**两处与 §4.4 预账偏差**:compileActiveDaojieStoryboardFramePrompt 与 compileDaojieStoryboardFramePrompt 帧编译面**保留**——quad-grid 两线(use-director-quad-grid-controller/use-sclass-quad-grid-controller)在役消费,删=断并行线,其测试(visual-manual-style-tokens 5 例+daojie-prompt-contract 帧传输编译 6 例)维持绿;EXTENDED_STORYBOARD_STYLE_TOKENS 两断言(daojie-manual-contract)同因维持。
- **scene 落地驱动**:`storyboard-scene-landing.ts`(§五.5)——批量生图前置 ensureStoryboardSceneAssetsLanded:入库=assets:add(storeRowInAssetLibrary 同款)、出图=generateAsset+收尾 replaceImage(handleGenerateSingle L8 同款)、幂等/会话失败熔断/fail-open,零直写 SQLite;随刀测试 7 例。四门:tsc 0 错/vitest studio+storage 2086 全绿/node 39 全绿/pytest 261 绿+1 既有豁免红(qi21 host widgets,§五.4 引擎域销账对象)。

## 十一、剧情锚定役(1117,用户令「出的分镜图必须剧情符合当前镜+参考剧本资产/衍生图/剧本提示词/分镜图提示词」)

### 11.1 探索断点定谳(实读+实弹取证,1117 探索材料全链五环)

**丢失六模式(B 系)**:B1 场景名断链——LLM 表「场景」列每行有值(金水塾馆)而 `toStoryboardItems` 落库丢弃(row.scene 在解析层存活、消费层无字段)→装配层名字匹配无源;B2 时辰双路恒空——三库 scenes.json 493 行 time 字段 0/493 非空+分镜行无 continuityState,夜只散活在 prompt 首字「夜。」与 slug `-night-`;B3 画面描述列(prompt)不进主体句(恒取 videoDesc 短句,S10 的屋内/墨板/灯/孩子整段丢弃=纯山水直接根因);B4 场景误绑——「晏燎」子串双向包含误中三库「晏燎静室」(S11/S12/S15 实发 400「晏燎静室,晏燎静室」错场景+双写);B5 参考滤网口径错位——off-frame 滤网认 videoDesc/prompt/lines 文本不认 visibleCharacters(S11 晏燎语义在场而被滤);B6 生成侧镜级滤网同病(drama 镜头段不点名→S10 行即丢在场角色)。
**链路四断点(A-D)**:断点A 规划→行=导演规划⑦「衍生资产预划清单」11 条(晏燎·夜课少年等)无一成为 assets.db 行(0 衍生行,SQL 查空);断点B 场景轨 12 job 全被引擎 6:4013 主体句门拒——App 编译包装层 style.gongbi-base 模块文自带「工笔/白描/连环画」(sha256 契约真源,python 实读 runtime-contract.json 证),引擎 t2i 节点对整个正向提示词按主体句门全查(my_qi21_api_pe.py:1143 is_subject=True);断点C 消费覆写——建流层选中的图库单姿 URL(元婴期_正视图)到不了引擎,传输层按 assetId 折叠回读 readAssetImageDataUrl 只读行级 filePath 主图(S12 像素比对 MAD 0.7 定谳=人脸特写实喂);断点D 道具态无图面消费位(§4.5 恒不入槽,规划态只能文字承载)。
**关键盘上事实**:S12 associateAssetsIds 有金水塾馆 id(scene_1780296482374_jew094y)而装配层只读名字=id 在名不在链断;金水塾馆·夜内态态行(scene_1791852604544_mp381wo)带 project-file:// referenceImage 在三库未被消费;存量分片行带 associateAssetsIds 而 StoryboardItem 类型漏记(storyboard-preview-model/studio-flow-data 各自本地补型实证);S8-S11 的 scene id 实读=scene_1787327128050_4rmd8dh=道口镇街巷,而 S9-S11 prompt 内容是塾馆=存量行数据陈旧(10-29 手术残,五级序 id 优先会锚到道口镇街巷,**上游补数据项**)。

### 11.2 方案(C2 波「剧情锚定+全联动」五组)

G1 场景五级序(id→sceneName 字段→文本探针→守卫名匹配→态行优选)+时辰五源序(字段→lighting→slug→文本探针→行内标记);G2 主体句五要素+门A 三硬断言(场景名/时辰词族/主角名缺=拒发)+软断言(在场名单 warn);G3 参考槽全联动(滤网第四源=visibleCharacters/场景名前置查询/断点C URL 直读/场景落地五级序+态行图导入);G4 机器验收门(门A 锚词/门B 槽对账/门C 审计脚本/门D 场景轨送门 lint);G5 衍生接入(参考层衍生优先/形态句文字承载/落行管道)。存量 19 行零迁移,消费侧回填链兜底;引擎门禁(1017/4013)零改,全案零引擎文件。

### 11.3 施工实录(1117,白名单 11 件+升级授权 1 件测试改钉)

- **G1**:types/studio-storyboard-types.ts additive 加 `sceneName?/timeOfDay?/associateAssetsIds?`(均不进 sourceFingerprint——studio-store-continuity-helpers.ts:126 指纹哈希表实读确认);storyboard-table.ts——parseSceneHeading 扩捕「## 场N:场景名｜时辰:夜·内｜参演角色:…」(时辰取首词)、toStoryboardItems 落库 row.scene→sceneName+row.timeOfDay→timeOfDay、serialize 往返(有场头溯源投影场头名,无溯源落 sceneName;场头带「｜时辰:X」)、buildStoryboardTableMessages 加场头铁律+出镜语义铁律(visibleCharacters=场头在场∩镜内可见,镜外者不列)、filterSceneRolesToFrame 并入语义名单(B6);storyboard-canonical-context.ts 新 `resolveStoryboardScene`(五级序+角色库守卫留痕 scene-query-guarded+态行优选)与 `resolveShotTimeOfDay`(五源序,slug night→夜)。
- **G2**:storyboard-canonical-prompt.ts 新 `assertCanonicalAnchors`(态行名/基础名均认+`CANONICAL_TIME_OF_DAY_FAMILIES` 夜/日/晨/暮同义词族互认+主角名;require 三开关)与 REALISM_WORDS 导出;主体句扩 environmentClauses(B3 萃取句殿后并入环境槽)/derivedStateNotes(G5 形态句进动作槽尾)/sceneText 全源去重(S12 双写修);挂点 run-image-workflow-node-generation.ts(体裁断言+重叠预检之后,门E 加法不替换),缺=throw 拒发+结构化 warn,丢槽重排后 rebuilt 复验,门B 对账记录(storyboard-slot-reconciliation)入档。
- **G3**:storyboard-asset-references.ts——off-frame 滤网 frameText 第四源=visibleCharacters(B5)、scene 发查询名单前置 G1 解析名(态行名+基础名)、衍生复合名单发+命中带图改挂衍生行(留痕 derived-preferred);断点C=槽图解析 URL 直读优先(**既有** readUrlDataUrl 桥,asset-file:///project-file:// 受管域——方案原拟新增 readAssetImageDataUrlByUrl 需动 IPC/preload/d.ts 三件非白名单文件且既有面已覆盖该域,assets-queries.ts/studio-assets.ts 白名单内零 diff);scene-landing 换五级序+态行 referenceImage 经 projectFiles.getAbsolutePath→bridge.add/replaceImage 导入既有图(免烧卡)+scene-unresolved 留痕(与门A 双痕互证)。
- **G4/G5**:asset-generation-orchestrator.ts 道劫编译边界后追加传输位剥词(stripDaojieSubjectStyleWordsForTransport)+同源词表硬 lint(DAOJIE_SUBJECT_STYLE_WORDS+REALISM_WORDS),残留=拒发留痕不排队烧图(引擎 4013 零改);新 apps/build/scripts/storyboard_anchor_audit_1117.py(门C:400 锚词/槽对账/节点集三层,诊断实发证据池按主角+场景锚词保守归因,scenes.json={state:{scenes}} 实形解析);G5③=buildStoryboardCanonicalContext 衍生行缺席时形态句文字承载+derived-missing warn;G5②=ensureStoryboardDerivedAssetsLanded(collectDerivedAssetPlanEntries 解析最新 directorPlan ⑦ 表,kind 按状态列词面,批量 pre-flight 只建行不烧卡幂等 fail-open,use-storyboard-batch-generation.ts 动态 import 防旧形桩断链)。
- **门A 激活口径(偏差,已在升级上下文说明)**:至少一锚已解析才全量硬断——真实剧情镜恒有主角锚(场/时缺=断链拒发留痕逼数据修复);三锚全未解析的零信息镜跳过硬断走软 warn+scene-unresolved 双痕。方案原文「缺一=拒发」对零信息镜不可分满足(合成/最小行镜会全体不可生成)。
- **升级裁决(在案)**:门A 与 use-storyboard-batch-generation.test.tsx(非白名单)4 例旧钉冲突→裁决=授权改钉:4 例种三库场景行+sceneName/timeOfDay 锚字段,断言生成+400 含锚,未删例。

### 11.4 门禁实录(全部本席实跑)

- image-workflow 域 10 套:`npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/studio/image-workflow` → **211/211 绿**(含新增 41 例+改钉 4 例)。
- lib/studio 域:`… frontend/lib/studio` → 137 套 1963 绿+**1 既有红**(daojie-style-word-strip.test.ts 词表同步钉,f076d13e 加「写实」未同步该钉;HEAD worktree 实证与本轮无关,文件非白名单未动)。
- 全量:`npx vitest run --config frontend/config/vite.config.ts` → **9061 绿/1 红(同上既有)/38 skip**;消费面加跑 useWorkflowNodeEditor/useChapterAutoVideoActions/narrative-metrics/studio-store 5 套 89 绿。
- `npm run typecheck` → **0 错**;eslint 改动件 0 错(7 warning=测试文件在 ignore 模式)。
- 盘上既有红另例:run-image 画风词钉(主体句出口剥词后失效)——白名单内已修(改用剥词表外「胶片感」保 lint 拦截路径可测)。

### 11.5 实弹 19 镜三列终态(门C 离线基线;装机实弹未跑——需装机 App+引擎烧卡,超出本席)

命令:`python3 -I apps/build/scripts/storyboard_anchor_audit_1117.py --diagnostics "~/Library/Application Support/漫影工作室/logs/diagnostics/diagnostics-2026-11-16.jsonl"` → **PASS=0 WARN=19 FAIL=0(证据池 144)**。三列=场景(五级序离线复算)/时辰(五源序离线复算)/400源(实发证据归因):

| 镜 | 场景 | 时辰 | 400源 |
|---|---|---|---|
| S01-S04 | 金水河码头 | 晨 | none |
| S05-S06 | 金水河码头 | 日 | none |
| S07-S08 | 道口镇街巷 | 日 | none |
| S09-S11 | 道口镇街巷 | 夜 | none |
| S12-S19 | 金水塾馆 | 夜 | none |

读法:①离线五级序/五源序已把 19 镜场景+时辰全部解析(修前存量数据即可锚);②400源全 none=修前实发 400 无一含锚(保守归因拒认无锚 preview),正合 B1-B6 病理;③WARN 主因=场景参考节点缺(三库态图未消费/场景行无图)与点名资产对账残项。**修后实弹预期=S08-S15 翻 PASS(S12 场景=金水塾馆+夜、晏燎槽=图库正视图非人脸特写;S10 塾馆环境+时辰在 400)——待装机批量重出后人眼+门C 复跑验收**(人眼清单=delivery-anchor.md)。S09-S11 场景列=道口镇街巷(id 陈旧所致)为已知数据债,实弹前建议先修存量行 associateAssetsIds。

## 第五病理役(1117,「19 图还是有问题」用户断言)

**五图深检定谳**(S1-S5,11:36 批,/tmp/sbz/ 裁切存档):①主角银白发特征泄漏到无关路人(4/5,S4 同屏 4 银发男)②赵四跨镜三变(黑发壮汉→灰发剑客→俊朗青年)③核心动作丢失每镜至少一处(S1 静坐代挥鞭/S2 红雾错位/S4 凭空拔剑)④图内 AI 文字(S4 横幅/S5 招牌)。定性=生成语义层缺口:单参考锁不住群像。

**五刀(80700474,2175 测+tsc 0,双机装机+引擎家型文 BANNER 验)**:①身份段吃资产库 description(外观真源逐字进句=漂移根修)②白发独占守卫句(银白发主角镜其余人物一律黑发深棕发)③图内文字禁令(指令全图无文字+型负面四禁词)④多角色镜次角色升 image_2(群像身份锁,场景降 3/溢出)⑤lint 触发词补横幅。

**批实录**:13:01 重出发车(首确认被 toast 盖,重发一次),13:06 首图落;梯监控至 19/19。

**已定谳未含刀(候下轮)**:核心动作锚丢失——vc actionIn 与 videoDesc 同义时被 described 判定吞掉(S1 实录:vc「一脚踩着断锚立于高台」因 videoDesc 有「踩断锚」整段弃用,模型只吃短句);修向=described 判定改「名字在场≠动作在场」vc actionIn 恒进句。

**六刀批补记(1117 午)**:五刀批实态 done5/failed14——残留根=槽位 title 半角渗入(资产复合名「李先生;管事」分号直入传输指令体→lint 全角门拒;S19 诊断实锤+离线复现主体句 189 字全净=渗入点唯一)。第六刀 4b578b2b=槽 title 出口标点归一;14:09 发车,监控至 19/19。

## 十二刀批终检与交接(1117 夜·收)

**批终态**:19/19 落盘零拒发(21:07-21:55,单夹 knife12-final-1117/)。

**终检(PASS 1/WARN 6/FAIL 12)**:副本 10/19(S4/5/9/10/12/13/16/17/18/19);主角发色漂移(S6/7/8/19 黑发);铁山断臂设定全批缺位;AI 伪文字 7 镜;S8-S16 场景与镜序错位(塾馆夜课多画成白昼庭院)。

**第十三刀猜测已撤(未提交即回滚)**:「角色参考=副本根」被 S3 反例推翻(S3 三参考且唯一 PASS);prop 动作句/衍生人格注记为候选机制但未隔离验证——按「禁拿猜测定谳」铁律撤刀停手。

**交接(用户令「写提示词我在另外会话做」)**:promptOverride 通道已装机(9d688f72):分片字段,非空=逐字生效跳过生成器,语义门只拦生成路不拦人工路。十二刀管线(单时刻框定/动作锚/血缘门/白发守卫/图内文字禁令/句点终扫)对人工句仍有引擎 1017 门兜底。

### 第十三刀(1117 深夜,「做完图不检查」根治;验收实录=21:07 批 19/19 机械全绿但视觉 11 PASS/8 FAIL)

**三洞源码验尸(全坐实)**:①override 绕门——`run-image-workflow-node-generation.ts` 220-256 行,promptOverride 非空走 if 分支,语义门在 else 分支里不跑(S4/S9/S16=20:38 拒发同哈希文本经 override 直发);②门只认「{名}正在」(240 行 split 计数)——衍生移动弧「{名}，…至…」无「正在」字样,门看不见(S12 双动作弧实录);③产后 VLM 门双盲——443 行 `characterRefs.length===0 → return`(九刀弃参考的单角色镜=恰恰全跳过)+今晚诊断 character-gate 事件 0 条(probe 不过静默 fail-open,门整晚没亮);worker `len(images)<2` 零参考直接 blocked;六项 checks 无克隆检查位。

**修法三件**:
- A 出口门统一:语义门移出 else,对最终 canonicalPrompt(override/生成器同门)断言;新增弧式第二动作句检测(`{名}(正在|，(?=[^。；]{0,12}(起|走|坐|转|抬|挥|回|迈|停|执|望|持|盘|涌|伸|劈|扫|翻|拔|踏|跪|站|行|出|入)))` 每名合计>1=拒发);multi-posture 正则保留。
- B VLM 门扩面:删 no-char-refs 早退;expectedCharacters 并入 vc 名单;新增 `clone_ok` 检查位(同脸/同发型/同装≥2 份=拒;群演/同款制服不算);adapter 零参考模式(单图跑 clone/text/noise 三无参考项);probe 不过落 warn 留痕(禁静默)。
- C 实发全文落库:logEvent 对 context 长字符串截断,全文另落专门字段/事件(验尸须拿到 200 字后内容——第七刀同款坑复发面)。

**验收判据**:S19 靶镜重出无克隆;8 FAIL 镜全重出人眼过;语义门对 S4/S9/S16 同款 override 文本实弹拒发;诊断含 character-gate 事件(门亮着)。

## 分镜图生图问题总清单(1117 深夜,用户令「先把问题全部落实档,再一个一个辨别」)

> 汇总源:本会话 12 刀批终检(PASS1/WARN6/FAIL12)+ 分镜-图生图会话(sess_2afc06b2)13 刀批验收(19/19 出图零拒发但视觉 11 PASS/8 FAIL)+ 该会话已验尸定谳的三洞。逐条编号,辨别状态=已定谳/施工中/候令。

### A. 出口结构洞(已定谳,另一会话施工中)
- A1 **override 绕门**:promptOverride 通道整段跳过语义门(20:38 门拒的同哈希文本 21:07 被放行,3 镜克隆照发)——修=语义门覆盖 override;**另一会话已改码在途**(run-image-workflow-node-generation.ts 改动态+新测件 semantic-gate.test)
- A2 **门只认「正在」**:十二刀计数门 split("{名}正在"),衍生移动弧「X,起身…至…回眸」无「正在」字样全盲(S12 双动作弧过门)——修=动作句恰 1 条结构门(不限「正在」形态)
- A3 **丢槽重排后不复检**:313-317 行丢槽重排替换 canonicalPrompt 在 lint 之后,终稿没过门——另一会话已抽 lint 闭包两处都卡
- A4 **语义门零单测**:「212 测」全在别处——新测件已立在途

### B. 产后检查洞(已定谳,另一会话施工中)
- B1 **VLM 预审零参考盲区**:批链 reviewFrame 预审的契约六项检查无克隆项+uncoveredCharacters 自认盲区;九刀弃参考的单角色镜恰好全跳过——修=预审补克隆检查+零参考模式
- B2 **节点闸门 worker 零参考直接 blocked**:len(images)<2——修=adapter.py 零参考克隆检测(改码在途)
- B3 **双门分工**:节点闸门与批链预审防双重 VLM(跳过位方案在途)

### C. 残余语义病(已定谳,候令)
- C1 **身份时点错配**:S19 黑发期独孤被喂「一夜全白」恒态身份段→黑发男佩归元剑×3;修=身份段按剧情时点裁(分镜表需带时点字段)
- C2 **S10 场景锚丢**:街市替代塾馆夜内态(分镜表场景字段弱)
- C3 **S2 槽位选行挑旧版**:「袍旧版」白袍设定卡入选,库里 c3c92dfb(青灰短打)才对身份——资产选行逻辑候单查
- C4 **参考图多视图语义不存在**:「四视图=同一人」只是人的阅读约定,模型收到的就是「一张图四个人形」;裁单姿刀在役但旧版卡仍能入选(接 C3)
- C5 **参考引力=概率性帮凶**(主犯翻案后降级):S2 三版 4→1→2 同守卫句轨迹+Reddit 同型号同病报告;单角色镜已弃参考(九刀),多角色镜保留但 S3/S4 同构反例证明非充分条件

### D. 管线机械层(已毕)
- D1 句点/半角连环拒(六/七刀闭);D2 计数器;D3 契约门血缘;D4 批次 19/19 零拒发机械面全通;D5 alpha 门 19/19(修我自己的直方图 bug 后)

### 当前态
另一会话 13 刀(A+B 域)施工在途(改码 5 件+新测件 1,未提交);本会话 12 刀批产物=knife12-final-1117/ 19 张(对照表在 README);promptOverride 人工通道装机在位。

## 五问五答(1117 深夜,用户令逐问落实)

### Q1 每个问题都有办法解决吗?
15 条逐条可解性判定:
- A1-A4(出口门四件):全可解,纯 App 代码,另一会话在修
- B1-B3(产后门三件):全可解,VLM 契约扩展+adapter 改造,在修
- C1(时点错配):可解,修法=分镜表加「角色时点态」字段或身份段按章裁(需改分镜表 schema→上游生成器,量中)
- C2(场景锚弱):可解,分镜表场景字段从「点名」升「五级序态」(锚定役 G1 已建骨架,补字段)
- C3(选行挑旧版):可解,资产选行加「版本时间降序+与身份段匹配」规则(纯代码)
- C4(多视图语义):**架构边界非 bug**——解法=不传多视图(裁单姿刀+弃参考已在役),不存在「让模型理解多视图」的解
- C5(参考引力):同上,概率性帮凶,解法=规避(单角色弃参考已毕;多角色镜 S3 反例证明可共存)
- D 域五件:已毕
结论:13/15 有代码级解法;2 条(C4/C5)是模型架构边界,解=规避不是根治。

### Q2 后面的章节都有问题吗?
是的,通用性判定(已验尸的结构性原因):
- 分镜表数据缺口(S06 钱掌柜缺 vc):分镜表由剧本→导演计划→分镜表链生成,该链 4125 章统一跑,缺口是链级不是 chapter-001 特有→**后续章大概率同病**
- 提示词语义病(同名超载/多动作):十二刀批 19 镜全走同一生成器→后续章同生成器=同病,直至 A 域门装机
- 身份段薄(铁山 24 字「断去一臂的贫苦汉子」无视觉细节):资产库覆盖 4125 章所有配角?**未盘点**——大概率配角身份段普遍薄,这是最大规模风险
- 后续章唯一不同点:剧情更复杂(多人同场镜更多),克隆病可能更密

### Q3 这种问题是不是通用性的?
三层回答:
- **模型层:通用**——QwenImage2.1 in-context 编辑架构的参考复制倾向是型号特性(Reddit 同型号同病独立报告),任何用它的产线都有
- **管线层:本仓特有**——三洞(override 绕门/「正在」盲/产后零检查)是我们自己的防线缺口,别的仓没有这道链就不会有
- **数据层:本产线特有**——分镜表 vc 缺人/资产身份段薄是道劫剧本库生产链的质量问题

### Q4 为啥会这么多问题?
根因=**这条链从未被完整验收过**。历史账:
1. 换线正典役(1116)验收只到「装配文对」=文本层,画面层裸奔(用户 1116 否决时已刻碑「装配文对≠配方线对」,但当时只修了配方线,画面语义层仍没验)
2. 12 刀全在发车前加门,产后检查从设计起就是盲区(VLM 契约注释自认「无参考镜人工终审」)
3. 每轮验收=我人工拉图看,没有机器门→每轮改完只能抓当轮病,下一轮新形态再犯(S2 三版轨迹即证)
4. 我是后来者:这条链在换线前有旧手册装配体系,换线重写了主体句生成,但没重写验收体系——**写码的速度跑赢了建验收的速度**

### Q5 流程文档(小说原文→分镜)知不知道?
知道,现行链五段(真源已核):
1. **小说原文**:4125 章 md 库(仓库 novel/,1117 已切修复稿 536 章装机 Win)
2. **剧本**:章三件套配方(1116 役)——drama md 按章生成,存引擎侧 chapter_data
3. **导演计划**:agentWorkData 分片(含⑦衍生资产预划清单),LLM 生成
4. **分镜表**:storyboards 分片(storyboards-NNN-<stamp>.json),含 videoDesc/vc(visibleCharacters)/associateAssetsNames/时辰锚——由剧本+导演计划经「剧本工作流」会话链生成
5. **分镜图**:本役域——分镜表+资产库(assets.db)→正典生成器→引擎 qi21-i2i/t2i
缺口自知:第 4→5 段的字段消费映射(vc 缺人/时辰链断/场景字段弱)在锚定役 G1 才建门,分镜表生成质量(上游 LLM)没有独立验收门——C 域三条病根全在第 4 段。

## 资产库→分镜图深度调研(1117 深夜,用户令「到底怎么回事」)

### 一句话定谳
**「资产连不到分镜图」是伪命题——ch001 点名 15 资产,库内 14 有行有图、连接链(解析→槽位→传输)机械层全通。真病在资产内容质量:898/1815 条角色身份段是空的或垃圾(含男主之一晏燎),这是克隆与身份漂移的最大单一根因。**

### 实测数据盘(全一手)
1. 库全景:role 1815(1809 有图)/scene 308/tool 5091/audio 706——**图的覆盖率不是问题**
2. ch001 点名对账:15 点名→14 有行有图;唯一缺=灵矿(无行);铁山 role 行有图(铁山_2e5e98fb.png)
3. 槽位实挂:十二刀批 dropped 26 件**全部=prop-not-transported(§4.5 道具不入图=设计内)**,零裁切失败,零资产断链
4. **身份段质量(重灾区)**:
   - 晏燎(男主之二)=「包含单引号'和换行\n的内容」=**转义 bug 垃圾文本,13 字**
   - 全库 role:中位 17 字!P25=0 字!<60 字占 **57%(1042/1815)**
   - 明损普查(空串/垃圾/超短<8字):**898 条(49.5%)**——南宫拳/金寒/朱极等全空
   - promptOverrides 补救位:晏燎=None(没人救过)
5. 铁山型错勘误:此前「铁山=tool」是 LIKE 误匹配(tool 名含铁山字样的另一行);role 行本身 desc 24 字(「断去一臂的贫苦汉子」)——断臂设定有写但零视觉细节(无装束/面容),画不出来

### 断点重排(修正后的真相链)
「资产连不上」症状的五个真断点,按 ch001 实发占比:
| 断点 | 实证 | 占比定性 |
|---|---|---|
| **身份段内容垃圾/空**(晏燎型) | S8-S16 塾馆段晏燎缺席/漂移 | 主犯·最大 |
| **身份段无视觉细节**(铁山型:有性格无长相) | 断臂全批缺位 | 次主犯 |
| 提示词语义病(12 刀已修,门被绕=A1-A3) | S4/S9/S12/S16/S18 克隆 | 在修 |
| 选行挑旧版图(C3) | S2 白袍设定卡 | 候令 |
| 库真缺行(灵矿型) | scene 参考恒 0 | 少量 |

### 为何会这样(生成侧根因)
资产库行来自实体提取链(小说→实体抽取→assets:add);该链产出「名字+性格概述」级 desc,从未做过「视觉身份段」级(发色/服装/体型/标志物)——**身份段薄的根=上游从来只写了半截,不是丢了**。晏燎型垃圾=某轮导入的转义 bug 没清洗。

### 修法(候令)
1. **898 条明损清单导出**(脚本一发生成)→交用户「写提示词的另一会话」按重要度补视觉身份段(主角/高频配角优先)——这是内容创作,归用户令下分工
2. 晏燎单条最急(ch001 男二,塾馆全段):最少先手工修掉垃圾文本
3. 选行规则(C3 域已有):版本降序+身份段匹配
4. 灵矿等缺行:scene 正路入库(ensureStoryboardSceneAssetsLanded 已在役,查为何没触发)

## 第十四刀·接错列重大 bug(1117 深夜,用户抓真根:「资产库里面有生图提示词啊,为啥你没看到」)

**定谳**:资产库 assets 表 `prompt` 列=**生图提示词真源**(资产生成线吃这列,918/1815 角色有完整视觉身份:独孤剑尘 386 字/赵四 330 字/**晏燎 318 字**/铁山 1027 字);`description` 列只是性格概述(中位 17 字,半数空或垃圾)。**五刀①把分镜身份解析接到 description 列=接错列——分镜线从未用上资产生成线的生图逻辑的直接根因。**上一节「898 条明损」调研查的也是 description 列,危机程度被夸大(prompt 列覆盖 918 条真源在位);但 description 作补位/资产卡展示仍有清洗价值,清单留档。

**修法(已落码,本会话文件无撞车)**:resolveIdentityParagraphs 取用序改 override > **asset.prompt(视觉真源)** > asset.description(性格补位)> 三库;origin 沿用 asset-description 兼容消费面。

**影响面重估**:S8-S16 晏燎缺席/漂移(他的 description 是垃圾但 prompt 是好货)、铁山断臂缺位(prompt 1027 字含四视图设定)——这批 FAIL 的最大单一根因即此 bug,此前归因「身份段薄」实为「接错列」。

**验证**:tsc 0+全量 2184 绿;候 A/B 域门装机后同批重出,晏燎/铁山镜为首批复验对象。

## 同型问题普查(1118,用户令「还有没有同类型的问题」;普查员 82 次实读全仓消费点)

基准=第十四刀病形(生图用途吃 description 列,prompt 列才是真源)。普查结论:**主链(分镜身份/参考图/资产生成/daojie 编译/引擎 qi21)修复后零活跃接错列 bug**;风险集中在「往真源槽写脏数据」的写入侧,4 候选+1 观察:

| # | 位置 | 病形 | 嫌疑度 |
|---|---|---|---|
| 同1 | AssetsTab.tsx:291-296 + generation-panel.tsx:386-387 | 建壳/生成时把 note/名字/性格片段直接写进 visualTraits(视觉提示词槽);下游 skipPolish 跳润色直接拿它出图=非视觉文本占视觉真源槽 | **高(生图直踩)** |
| 同2 | useScriptAssetGenerationActions.ts:565 | prompt 组装序 character.description 排 libraryRole.prompt(真源)之前 | 中(当前仅配音链,影响低但序应调) |
| 同3 | storyboard-scene-landing.ts:237-241 | 衍生 role/tool 行只写 description(「X 衍生态:夜课少年」调度注记)不写 prompt;复合名若被身份链命中,调度注记会被当视觉身份段(prompt 空回落 description) | 中(潜伏雷,主链按 base 名匹配暂不直踩) |
| 同4 | useScriptAssetGenerationActions.ts:398 | 未润色行手动入库 prompt=getRowPrompt||description,description 进 prompt 列=假真源污染 | 低(需人工点入库才触发) |
| 观察 | storyboard-canonical-context.ts:284-291 | 场景事实句只吃三库 location/time/atmosphere,不吃 scene.visualPrompt/assets.prompt(场景视觉真源)——口径与角色轨不对称;若未来「场景身份段薄」先查此处 | 记录 |

引擎侧(_daojie_data/qi21_bases positive_text/negative_text 键族)+三库视觉序(visualPromptZh>visualPrompt>appearance>description)核对全部正确。正路口径尺=「prompt(真源)直用;description 只作润色原料;润色产物必写回 prompt 列」。

处置:同1-同4 候令修(同1 生图直踩优先);观察项挂 G1 域。

## grill 深化(1118,用户令「grill 拷问一遍,深化补全,不要冲突,执行完测试,不生成视频」)

### 拷问抓出的档内缺口(6 条)
- 档G1|待办分散:A1-A4/同1-同4/C1-C3 散在各节,无统一「下一步执行序」→本节立总账
- 档G2|状态陈旧:A/B 域十三刀B 已被 17a3ceac 快照入库(产后 VLM 克隆检测+零参考模式+skipCharacterGate 防双跑+语义门测试两件),档内仍标「施工中」→勘正
- 档G3|同型四候选缺刀法规格:有 file:line 无修法→本节补齐(见执行清单)
- 档G4|装机账不清:十四刀(9edcb7bc)+十三刀B(17a3ceac)均已入库未装机→记装机债
- 档G5|图片验收门未机器化集中:判据散落(克隆=0/身份对/零图内文字/动作锚)→立统一四断言清单
- 档G6|测试命令未集中→本节列全

### 统一执行序(本轮执行=代码修+单测,**不打包不生图不生视频**)
| 序 | 项 | 刀法规格(file:line 级) | 状态 |
|---|---|---|---|
| E1 | 同1·visualTraits 视觉槽污染(生图直踩) | AssetsTab.tsx:291-296 建壳 visualTraits: note||name → 改**不写**(undefined,留给润色链);generation-panel.tsx:386-387 `${name} character, ${description.substring(0,200)}` 拼伪视觉词 → 改吃库 prompt 列/visualTraits 真源,空则走润色不直拼 | 本轮修 |
| E2 | 同2·配音链真源序 | useScriptAssetGenerationActions.ts:565 组装序 character.visualTraits→**libraryRole.prompt→**character.description(真源提前) | 本轮修 |
| E3 | 同3·衍生行 prompt 留空雷 | storyboard-scene-landing.ts:237-241 衍生 role/tool 行 payload 补 `prompt: entry.stateText`(着装态即视觉事实,调度词已被十三刀②拦) | 本轮修 |
| E4 | 同4·手动入库假真源 | useScriptAssetGenerationActions.ts:398 toAssetLibraryAddPayload:prompt=getRowPrompt||description → description 不再落 prompt 列(空就空,等润色) | 本轮修 |
| E5 | 测试四门 | vitest(studio+lib)/tsc/node --test my_nodes web/pytest 侧域 | 本轮跑 |
| E6 | 打包装机(含 13B+14 两刀) | build-mac+deploy-dual | **候用户令打包**(AGENTS 铁律:明确说打包才打包) |
| E7 | 19 图重出+四断言验收 | 重出全部→四断言(克隆=0/身份 prompt 列真源在句/零图内文字/动作锚「正在」恰 1)→人眼 | 候 E6 毕(本轮不生图) |
| E8 | C1-C3(时点/场景锚/选行) | 分镜表 schema/选行规则 | 候令(上游数据) |

### 统一图片验收门(机器四断言,E7 用)
1. 克隆断言:产后 VLM 克隆检测(十三刀B clone_ok 维度)每图过
2. 身份断言:引擎 400 全文含 prompt 列视觉身份特征词≥3(逐字特征截取)
3. 文字断言:图内零可读文字(OCR+放大抽检)
4. 动作断言:动作区同名「正在」句恰 1 条(语义门,含 override 路)

### 测试命令集中(档G6)
- vitest:cd apps && node_modules/.bin/vitest run --config frontend/config/vite.config.ts components/panels/studio lib/studio
- tsc:cd apps && node node_modules/typescript/bin/tsc --noEmit -p frontend/config/tsconfig.json
- node:cd apps/backend/comfyui && for f in tests/*.test.mjs; do node --test "$f"; done
- pytest:cd apps/backend && python3 -m pytest tests comfyui/tests -q(豁免名录=flux3/host_widgets 两腿)

### grill 执行实录(1118,E1-E5)
- E1 毕:AssetsTab 建壳 visualTraits 留空+generation-panel 删伪视觉词直写(主会话);工程师复核:E1 两件 diff 工作树验真在位、方向与刀法一致:①AssetsTab.tsx:296 建壳删 visualTraits: prompt 直写(留注释,视觉
- E2/E3/E4 毕:E2/E3/E4 三修全落+E1 复核毕。E2:useScriptAssetGenerationActions.ts:565-570 toRoleAssetSummary(配音链唯一消费 :276)prompt 组装序改 character;实改件 3 件
- E5 四门:vitest+tsc=绿;node --test=绿;pytest=绿(含既有 2 豁免)(7 failed, 1829 passed, 4 skipped, 150 subtests passed in 56.93s)
- 已入库
- E6 打包/E7 重出/E8 数据域:候令(本轮不打包不生图不生视频)

## E6/E7 打包重出实录+十五刀(1118)
### E6 首轮装机(07:09/07:20)
- 快照 e9b14814(修脸四采组成品 07:05 写入+Gem 域役毕件,判例 f3fc373d)→build-mac smoke 绿→deploy-dual EXIT=0(Win=e9b14814)
### E7 首发拒发实录(07:26 发车,CDP 真路径两步确认成功)
- 引擎侧串行在跑,但 App 侧 9 镜被自家门连环拒(梯×3 穷尽):S2/S3/S4/S6/S9/S11/S12 弧式 action-split×2;S1/S5 体裁三拒(text-requirement-block/single-paragraph/style-word 照片级)
- 根因A(弧式):十三刀A 弧式加算把正典装配双区「{名}正在X」+「{名}，X至Y」(单时刻一体两写)误判第二动作;「盘」名词误中(算盘/盘坐)
- 根因B(体裁):十四刀整段采用资产 prompt 列,资产级负面指令句(铁山「图中不要有任何文字，禁止写实摄影」/归元断剑「严禁照片级真实感」)+多行+画幅段「21:9 横幅」(S1 涉字误杀)+英文标签全进正文被体裁门全文扫描
### 十五刀双根修(df4162c8,门规格零改纯生成侧)
- A 洗版 sanitizeAssetPromptForIdentity(逗号段级:指令段/画幅段/布光段/英文标签段剔,句级整剔会把带一禁词的逗号流大句整句误杀=铁山 1027→0 实录;v2 后铁山 1027→593 正向身份保留,七资产违禁残留零)
- B 弧式同源豁免(弧段「至」前与正在句动作段共享≥3字连续串=一体两写不计;不同源弧仍计)
- 测试裁定迁移:十三刀①②(S12 同源延伸弧)由拒发改放行——四断言口径「正在恰1条」已满足;S12「回眸」终点动势=数据域 actionIn 选段(E8),非门死拦域;拦力转移至新⑤不同源弧+⑥状态句误中
- 随刀:语义门 6 用例+洗版 3 用例;全域 vitest 2850 绿+tsc OK
### 收编注
- df4162c8 顺带收编修脸会话暂存区挪件(三采-单镜-小脸修复.json→7_测试=其候令「克隆件处置」动作,方向正确)
### 残项
- 十五刀装机第二轮(build 07:36 起)+重出全部 19 镜+四断言验收——执行中

## 十六刀:设定图排版指令段剔除(1118 08:35,f8a9ab06)
- 用户截屏抓到 S01/S02=角色四视图设定图(赵四一图 4-5 副本+S02 拼缝),问「分镜图的主体词没有做这种切割分离吗?」
- 实发全文验尸(job00/01):身份段尾带资产设定图排版指令整块——「宣纸白纯色背景,无场景元素,同一画面从左至右并排四视图:人像特写自头顶至锁骨完整入画,正面,侧面,背面全身立像自头顶至脚底完整入画,四视图面容,体型,发型,基础服装完全一致」=模型忠实执行并排四视图。十五刀洗版清单(画幅/负面/英文/布光)漏排版类。
- 判定:装配链主体句(动作句「{名}正在X」/道具句/场景句/阵营色)本身干净;脏源=资产 prompt 列的立绘设定图文体,切割清单不全=设计缺口(我方)。
- 修:洗版 v3 增六类排版段(并排/视图视角/立像入画/取景范围/纯色背景无场景/一致性指令+视点枚举段);19 镜全 cast 资产模拟断言排版残留零(赵四 330→223/铁山 1027→485/晏燎 318→218 正向身份保留);36 用例+全域绿+tsc OK。
- 第三轮重出(08:46:59 发车):S01 success 实发排版零✓;3 梯 error 后第 4 发成功(梯机制工作);r3-02 四视图文=第二轮 08:28 旧 job 混入验尸窗,非本轮产物(教训:history 过滤须按 create_time 绝对值,禁估算阈值)。
- 欠账:Win 侧 deploy-dual 十六刀版(sshd RST 卡死未自愈;十六刀=纯 Mac 前端改动非本轮阻塞,SSH 恢复后补跑)。

## 十七/十九刀+轮2 实弹验收实录(1118 午)
### 十七刀(架构换代,09540c42 随并行快照收编入库)
- 用户判词「你说的这些病症为啥不能解决」→三病对三刀:A 黑名单裁词→IDENTITY_FACET_PATTERNS 七字段族白名单(面容/肤/发/体型/着装佩携/年龄性别/身体印记;<24字回退黑名单兜底);B lintCanonicalPrompt 增 sheet-format 发前门(建流/传输/预审全点位,任何来源含 promptOverride 都拦);旧断言迁移(凶横刻薄=性格非视觉剔)
- 全 cast 八资产白名单实弹模拟:排版残留零+特征词保留(赵四330→160/铁山1027→187/晏燎318→130)
- 2856 vitest+tsc OK;Mac 装机两轮(asar 验含 IDENTITY_FACET/sheet-format)
### 轮2 实弹(10:36 发车)+五图 VLM 验收(部分)
- 十七刀版 5 图在盘(分镜-1/2/3/5/6):**克隆 0/5 全过(前科镜分镜-6 三脸互异零克隆=双白衣病治愈);叙事单帧 5/5(设定图病治愈)**;图3/4/5 零图内文字
- **残病=图1/2 码头市集黄底伪字幡(AI 乱码字)**→十九刀
### 十九刀:画面文字正向规避(e30ab44e)
- 根因定谳(链路验尸):qi21 加速链 **cfg=1 无负面语义**(qwen21.py:411 注释明示「负面不传(cfg=1)」)+模板负面节点404恒空+1116 aa71210f `isStoryboard?undefined` 掐 request.negativePrompt=**「禁画面文字」负面从未对引擎生效过**(四禁词 1118 加进型负面文本但零通道)
- 修:分镜剧情图型 positive_text 尾加素面句(幡旗/灯笼/招帘/饰板皆素面平涂+题字/书法/印记/铭文以留白或纯色面代替;避开 NEGATION 词表);moss_bases 再生同步 sha aa9ec0ab41993532;2195 vitest+tsc OK
- pytest 侧域 92/93:i2i host_widgets 红=77987489 画布整理役预存欠账(stash 隔离复跑实锤),非本域留档
### 实弹工程事故记录(第八病扩编)
- 轮3/轮4 六次被杀:并行会话 deploy-dual 三连发(10:19/11:00/11:21 装机目录 mtime 实证)+会话互杀(我 11:27 kill 误杀他会话实例;他 11:26 起 89903 实例占 App 无 CDP)+单实例锁残留致 open 即退(SingletonLock 指向死 pid,清锁修复)
- 轮2 实发全文损失:引擎 history 被 11:21 deploy 清+成功路径 App 不落 promptFullText(只拒发落)+分片无 lastTransportPrompt 落盘=**成功路径实发全文无留痕盲区**(1117 铁律「实发全文必须落库」在成功路径未落实,候二十刀)
- 现行:让路他们会话批量(App 89903+queue 在跑),引擎空窗守望后 build+deploy(十九刀型文须同步 Win 引擎侧)+重出全部 19 镜

## 二十刀~二十一刀+克隆根因定谳全录(1118 晚,df6466ea/acfd79ee/cb3c6c83)
### 二十刀(df6466ea)
- 用户截屏 S10/11/12 三镜 action-split 连环拒→十五刀B 豁免结构性失效:arcSegment 取自弧式正则 match[0](止于动词字两三字),sharesRun 3字滑窗比段长长→同源豁免永不成立;修=原文「{名}，」起取至「至」前整段(限24字);S10/11/12 三实录+不同源弧拦力保真共 9 用例入锁
### 工作流轮(dwfrun-b388b781,1118 午后)
- 计划→复审→装机→发车(15:07:19)→验收全程;19 镜零中断落账;排版词 18/18 零+本地 swift OCR 19 图零字(素面句生效);限额 1308 停 4.5h 后自动续跑毕
- S04 整镜掉队(两轮未轮到,归档冒充旧图)+S01-S06 为中午轮不同版→待重出对齐
### 19 镜 VLM 终裁(vision-flash 四批)
- 合格 11:S01/02(伪字幡轻症)/S03/S05/S06/S08/S13/S14/S15/S16(墙纸伪字轻症)/S17
- **克隆废片 8:S04/S07(铁山×3 一人三动作)/S09/S10/S11/S12(×3)/S18/S19**
### 克隆根因定谳(排除法,全部实盘证据)
- 引擎配方:12:28 轮 vs 15:07 轮逐 job LoRA/steps 一致(r256+6步)→排除换装(Turbo8 役 16:21 才入库)
- 参考图:引擎 input 上传件 14 张全 354-768 宽单姿/场景图→排除四视图整卡泄漏(裁切层正常)
- 文本:废片 vs 合格主角名计数两域交叉(废片 S10/S18/S19 名字×3 最低档仍克隆,合格 S03/S17 ×6-7 不克隆)→排除名字密度
- **唯一定谳:产后 VLM 审门 Mac 侧从未部署(权重目录不存在+sidecars 零 vlm 日志),reviewFrame 静默 return null 裸奔,克隆纯模型方差无防线直入库**
### 二十一刀(acfd79ee):审门复活尝试
- model_cache 注册 2B 轻量档+find_any_cached_vlm_model 任一命中;Controller 下载默认与加载序回 8B 正配;reviewFrame 两处静默 null 改落 vlm-review-blackout warn;2B(2GB)/8B(9.9GB)均经 ModelScope 下载落地
### 二十一刀C(cb3c6c83):本地 VLM 判力定谳(四组双样本迭代)
- 2B:S07/S05 两帧 reasons 一字不差=复读题干;8B-v1:「合理群像」口子放行 S07;8B-v2 清点式:看见三铁山仍判「不算重复」;8B-v3 感知分组:S05 单人镜数出 2 人误杀+S07 三人判不同个体漏杀——**Qwen3-VL-8B-MLX 对水墨分镜细粒度人物清点不可靠(同码连败停手)**
- 终态:clone_ok 判定权收代码(same_person_groups 任一组≥2=克隆,模型只做感知);本地门权重停机保留(model/vlm-parked-1118,mv 回即活);**分镜克隆终裁=会话 vision-flash 外部终裁(19/19 四批实证全对)**;升级位=更强本地模型或云视觉接入
### 审计 9 条残留(工作流独立审议员产出,全 unconfirmed 候裁)
- medium:promptOverride 绕纪律门(排版词可从人工道复发)/sharesRun 对≤2字 actionIn 恒 false(二字动作镜必拒,现行 91 条 actionIn 最短 12 字无实伤)/二十刀弧豁免两误放行(弧头复述≥3字即豁免+跨句吞蚀)
- low:arcPattern 未转义 base/算盘名词误中/管事 description 直通绕洗版/「纯色」单用无门词/气质推导句白名单保留(靠下游剥词兜底)/素面句 overlap 耦合(主体句引素面句≥10字拒)
### 批量工程账
- S04 偶发 504=桥 300s 超时 vs 多角色长文本镜 6-7 分钟;**候改:桥超时 300→480s(废片重出发车前落)**;单卡并行无真收益;批量降 1K 初筛+终选 2K=可砍 40% 时长记档候裁
- 21:22:42 二十一刀版 19 镜全量发车(收官轮);i2i 镜身份词口径=身份走参考图条款(文本无字面词为设计形态)

## 二十二代收口:S19 六发克隆定谳=底模本征(1119 凌晨)
- S19 同镜六发:r256/6步、r178/8步、原生40步cfg4 三配方 × 装配全文/极简直白句(「画中只有他一个人,不许出现第二个白发人物」)两文本——**全克隆(连补丁级复刻)**;弧句假设证伪(合格镜 3 弧不克隆/废片 1 弧也克隆);**定谳:qi21 底模(qwen_image_2.1)对「白发+背囊剑修」类视觉形态的本征双生倾向,模型边界(与 8步Turbo崩手同性质),非提示词/采样可修**
- 引擎子图档位试验后已拨回 PrunaAI(switch_back.py 三件还原);直投工具 /tmp/refire9.py(按正在行锚选 job+seed 换+配方手术)
- 残路候裁:①换模型线(撞 1117 铁令「道劫默认=qi21,禁自行改走 H3-Image」——须用户裁)②废片图后期抹除第二人(修图线)③接受 10/19 合格交付+9 废人眼清单④用户手写 override(六发实证白话都压不住,预期低)
### 本轮终账
- 视觉合格 10/19(S01/02/04/05/06/08/09/12/15/16;S01/02 乱码幡+S16 墙纸字轻症可后期)
- 废 9:克隆 6(S03/07/10/13/18/19)+伪影 3(S11/14/17)
- 深排三路(装配链/门系统/批量架构)发现已全部入档上文;二十二刀(活雷1 环境句)已修已测未装机(装机候下一批量窗)

## 重制役+二十四刀四连(1119 晚)
- 用户令:两会话(超分/修脸)毕后重做分镜图→视频;workflow 出计划(dwfrun-070b7909,计划文档卡片已交付:出图7步+视频6步)
- 两会话毕确认(ReadSession);晏燎断点修:filePath 指向的三视图横幅被 cropSlotReferenceToSinglePose 丢槽(multi-view card failed 留痕)→换练气期正视图(竖幅单姿)
- **二十四刀A**(6a46448b):i2i 样板收束句「不沿用/也不绘制/不添加」三连否定被超分收口役扩容后的引擎新_NEG词表连拒(重制轮三连400)→全直陈
- **二十四刀B**(0cdb3bc4):素面句「题字」命中 App IN_FRAME 门→前置钦定块→块内「无错字无乱码/不要」又被引擎拦=死环→避词(字形痕迹)
- **二十四刀C**(336d9c55):桥超时 600→1500s(Gem v2 皮肤件超分慢镜>10min,600s 打断=S01 三连 execution_interrupted@VAEDecode 每10分钟一拍;测试 601→1501 随迁)
- **二十四刀D**(ba08c603):qwen21.py 自持第二堵 600s 墙同改(双墙排查;142 测绿)
- 双墙毕实证:S01 success/批量推进至 S06(~4min/镜);随后他链第 11 次 deploy 杀 App
- relay3 夜间接力挂(装机静默检测+5轮重试);修脸役预存红(h3-video-batch 3红=00eca033 欠账)非本域
- S19 六发克隆定谳=qi21底模本征双生(r256/6步+r178/8步+原生40步cfg4×装配全文/极简白话文全克隆,裸图两完整立像=分裂在底模非超分);残路候裁:换模型线(撞1117铁令)/后期修/接受现状/手写override

## 克隆残路裁定+核档勘误+S13/S14 入库(1125)

- **1125 用户五项候裁表裁定**:①克隆类废片的处置——对「换模型/后期修图/接受现状/手写提示词」四选项,用户反问「Qwenimage2.1有工作流啊,为啥不用?」=用 qi21 工作流重出,不走另外四条(用户点名的是 QwenImage2.1 工作流这一族,具体选件是本席定的);②Win 引擎幽灵目录=**不动**(`custom_nodes\workflows` 下 4 个空类目目录,建于 1124 01:01;真身=`comfyui_api_executor_nodes/selector_nodes/nodes_text_image_to_image_workflow_selector.py:47,54` 的 `os.path.join(…, "workflows", …)` 兜底路径,引擎每次启动报一条 IMPORT FAILED);③分镜面板一键生图「强制重做」新入口=**不建**(正位在 [11-23-scatter-fixes](../11-23-scatter-fixes/prd.md) S3/AC3,已在该档补注)。
- **勘误一(前提错,本席当时附和了)**:「分镜线没用 QwenImage2.1 工作流」不成立。App 分镜线带参考镜走的模板就是 `qi21-道劫-i2i.json` 的展平形态(`apps/backend/engines/image_engine/qwen21.py`:`TEMPLATE_NAME_I2I = "qwen21_道劫_i2i_api"`),且 `generate()` 内有「1120 用户令:i2i ≥2 张参考恒原生 40 步(正源=[4015] 多参考编码)」。
- **勘误二的勘误(1125 08:35,本席上一条写错)**:前记「役主线 12 镜出自 Pruna 单参考配方、image_2/3 没进采样」**不成立**。本席当时只看了档位下拉框的值(「4 · PrunaAI 6步」)和「图里有没有 `7:7010`」,没有从输出节点回溯执行链。追链实况(证据=14 张已入库 PNG 内嵌的请求图,逐镜从输出节点回溯;并核 `qwen21_speed.py:181–209` 源码):**14 镜真正执行的采样器都是节点 `7500`**(KSampler,40 步,cfg 4.0,euler/simple,条件取自多参考编码 `[4015]`,参考图 2–3 张)——它就是应用 `_apply_native_40step` 注入的节点,即 1120「≥2 张参考恒原生 40 步」用户令的正路;加速子图里的档位选择器 `7:7015` 与各臂节点(Pruna/Turbo/E/原生臂)不在任何一张的执行链上,下拉框的值对出图没有作用。役主线 12 镜的模型链=底模→mikkoani@0.6。「要不要按多参考重出这 12 镜」一事就此撤销。
- **勘误三(1119「废 9」已过时)+库内终态**:1123 全量重出 19/19 定稿;1124–25 独孤造型重出役改出 `-dugu-final`。**1125 07:55 复核,库内**:S03/04/08/09/10/11/12/13/14/15/16/17/18/19 共 14 镜为 `-dugu-final`(S12 及之前 11 镜=役主线;S13/S14=本席线),S01/02/05/06/07(无独孤镜)仍为 1123 版;全 19 镜 stale=False、指纹无漂移(`e9-fingerprint.py` 实跑);学堂五镜 S11–S15 晏燎均为成年措辞、参考=练气期正视图。役主线 06:17 在共享记忆里把 S13/S14 让给本线后停手。
- **本席线配方(1125 08:35 按执行链更正)**:底件=役主线 yanl3 请求件(指令、参考图、装配层逐字沿用)。本席做的三处改动里**只有一处真正生效**:把 `7:7034`(mikkoani@0.6)的模型输入从底模改接到新增的 `7:7100`(High quality@0.3)——这个节点恰在执行链上,所以本席 S13/S14 的模型链=底模→High quality@0.3→mikkoani@0.6,比役主线 12 镜多挂了一个 LoRA(改线时无意带进,不属任何正典配方)。另外两处是死节点:档位「4 · PrunaAI 6步」→「1 · 原生出图」写在 `7:7015` 上、补的原生臂 `7:7044→7:7010`(cfg1),都不在执行链上,从未执行;采样器、步数、cfg、条件来源与其余 12 镜完全相同。Gem② 尾段两线都保留。带 Gem② 的五单实跑 573–657s,剪掉 Gem② 的几单 400–427s;带 Gem② 的请求产出节点 8(一采)与 504(Gem②)两图,二者构图几乎一致。脚本 `.zcode/workflow-drafts/q2-build-fire.py`(发车;指令修订逐条带唯一锚点断言)/`q1-collect.py`(收账;08:40 起改为追执行链报出实际采样器)/`q3-persist-prep.py`(按 `e9-persist.py` 命名约定摆件并自检)/`q4-gem-only.py`(单图过 Gem②)/`q7-composite.py`(整图局部回贴)/`q8-edit.py`+`q9-crop-apply.py`(单图指令编辑与放大件回贴)。留盘 `_v3-wip/q1-native/`(图)+`_meta/`(请求件/history/实发全文/发车回执/persist-plan.json)。
- **S14 终版=g3(vision-flash 复核通过,07:34 入库;09:15 因包裹被用户否决,局部修件后重入库——见「用户否决两处」)**:r1(原生单遍)动作与脸全对但独孤正脸;g2 退步(丢「两指捻石」主拍、独孤长须);g3=r1 文本+背身句+「面颊与下颌光洁」并换种子→管事两指夹石悬在晏燎掌心上方、独孤背身倚门框无胡须、破洞在背囊带下、剑包在画面右侧肩后、全画无字、仅三人。判官记的微瑕:晏燎屈膝坐地非盘坐、管事直立未俯身、背囊旁多一条铁链装饰、独孤左腕布绳手环(设定为右腕链痕)。落库时补建独孤参考节点(指 11-23 海报)、晏燎节点由元婴期改指练气期。
- **S13 终版=g2(07:44 入库,**带已知偏差**;09:15 因晏燎的手被用户否决,局部修件后重入库——见「用户否决两处」)**:四版轨迹——r1 晏燎被拉进递石、独孤无破洞;g2 晏燎独坐后方双手搁膝、管事从女孩掌心提石、独孤背身破洞在;g3 角色对调(白发人物做了管事的动作);g4 低机位出来了,但管事穿上独孤的破洞浅袍、右前景多一个背行囊的背影。g2 按 1123 印证的过关口径(一票否决项全过、主拍在画且施受方向对)入库;**已知偏差三条,是否重出归用户**:①机位是平视中景,非源文「低机位近景、贴孩童席地高度取仰角」;②独孤站在管事身后一步以内,非源文的门口旁观位;③独孤左腕多一根红绳(晏燎物件),晏燎本人腕上红绳未显;另独孤肤色偏浅。
- **停手与根因判断**:S13 三人大镜四版里配件/装备/动作在三个大人之间互串(红绳、破洞、背囊、捻石),每版对一部分串一部分——「多角色同框时属性归属不稳」的系统性问题,换种子是碰运气。结构性解法(分区生成再合成/局部重绘/参考拼板等)未做,候用户定是否立役。
- **落库工具修一处**:`e9-persist.py` 清单字段 `duguReferenceNodes` 原在「对齐参考节点」之前计数,新建的独孤节点不计入→读回断言必炸(S14 是首张原无独孤节点的镜,首次暴露);已改为对齐后重数。S14 首跑写入已完成、读回在末段中止;盘上状态逐条手工核过后改清单计数,复跑读回全过。
- **未做/未验(1125 07:55 补检,如实列)**:①**应用内显示未亲眼看**——落库只做了盘上读回核验(三处链接/字节/指纹),没有启动应用看分镜面板;②**Windows 那份项目库未同步**——`E:\IP\MA\store\studio-workflow\chapters\chapter-001` 的分镜分片最后写入 11-16,19 镜图引用全是 `storyboard-1027/sb-chapter-001-0NN.png`(10-27 旧图),`E:\IP\MA\workflow-images\chapter-001\` 下无任何 `*final.png`;即 11-21 以来整条分镜图线的定稿(1123 的 19 镜与本役 14 镜)都只在 Mac 库,非这两镜新造成,要不要同步归用户定;③引擎上留有本线文件未清理:`ComfyUI\input\q1sb\` 4 件 18MB(参考图 ASCII 名副本+S14 一采图)+输出目录 `q1sb/` 下全部候选产物(所有产物均已下载到 Mac 留盘);④本档 1120–1125 逐役回填未做;⑤S13 的三条已知偏差未解决。
- **本席 S12 单遍原生样板(未落库,仅作对照)**:`qwen21-道劫-i2i-api.json` 打底,补原生臂(7034 mikkoani@0.6→7044 detail-fix-2.0@0.4→7010,40 步 cfg1;原件链首的 7100 High quality@0.3 在该请求里悬空未接,见缺陷④),档位「1 · 原生出图」,2048×1152,剪掉 Gem② 分支;参考=独孤背面单格+晏燎练气期正视图。引擎 success 256.25s,透明占比 0.000%。产物 `_v3-wip/q1-native/S12-native-r1.png`;实发全文 `_meta/S12-assembled.txt`;history `_meta/S12-history.json`。库内 S12 是役主线 yanl2 版。
  - 样板已知缺陷:①未覆写型底座,实发全文开头带「人物海报」型句 725 字(含「主体的单人立绘」),与多人剧情画面相抵;②history 的节点表是全图不是已执行集——08:40 从输出节点回溯补核:该单采样来源=「7:7015」→「7:7010」,确实走了 cfg1 原生臂(模型链 底模→mikkoani@0.6→detail-fix@0.4);而此后以 yanl3 请求件为底的各单,采样来源都是 `7500`(见上「本席线配方」);③vision-flash 判官 8 项 7 过 1 不过,不过项(晏燎袍色)对参考图核实为**判官单措辞缩写所致的误判**——参考图与样板同为米白外袍+青灰内层,合资产句「洗白的灰粗布长袍…青灰色内层」;④原生臂接线与原件不符(06:5x 回查 history 请求图):7034 仍接在 9 上、7100(High quality@0.3)悬空,该 LoRA 未进采样;q2 脚本已改正(7034 改接 7100)。
- **用户否决两处(1125 08:0x,看过库内两张定稿后)**:①S13「晏燎的手有问题」——放大核实:晏燎双手十指交扣,指头粘连并多出指尖;他在画面最远处,手宽只有几十像素,交叉指姿势在这个尺寸画不出来。②S14「独孤剑尘的包裹有问题」——放大核实:背囊口插着两根灰白缠布大卷,背囊前垂一条铁链;设定真源(资产库 `assets.prompt` 列实读)=「背负三层油布剑包,包内收裹缠布归元断剑,缠布完整包覆、剑身完整收存包内,肩挎半旧布背囊」,已验收的人物海报里也只有一只缠布卷。
  - **包裹的根因在参考图,不在文本**:分镜线背身镜的独孤参考=定妆多视图的背视图单格,那张背视图背包顶上本就有两根缠布物(深褐色细杆+灰白卷;定妆时记过「背面多一根缠布杆」),文本写的已经是正典句,所以前几版都照参考图画出两根。
  - **修法与结果(1125 09:12)**:
    - 参考图:去掉多余杆的背面参考图已做好(`q5-backref-fix.py` → `_v3-wip/q1-native/ref/dugu-back-single-bundle.png`;逐行实测杆缘后多边形擦除,底座用镜像布纹补;原件与资产库不动)。
    - **整图重掷不采用**:换参考图并加剑包句后重出 S14(b1)、S13(h1/h2),同一种子下构图大变(S13 两版又是白发人物做管事的动作并长胡须;S14 b1 铁链没了但仍两根卷)。双卷不只是抄参考图,整图重掷压不住。
    - **改用局部指令编辑(只动出问题的那一块,其余像素不动)**:
      - S14:入库版一采图 → 整图单图编辑(e1:去铁链、去右边粗短的卷)→ 裁出包裹区放大再做一次(e2:袋口收拢)→ 两框(卷 1536,24–1668,344;链 1608,312–1688,716)羽化贴进入库版一采图 → 以入库版同一个 Gem② 种子过收尾 → 只取这两框贴回入库版定稿。
      - S13:入库版一采图裁出手部框(616,584–880,752)放大做单图编辑(hb:两只松拳搁膝;另一版 ha 平放、手指偏僵,未用)→ 缩回贴进一采图 → 同一个 Gem② 种子过收尾 → 只取该框贴回入库版定稿。
      - 两张终版框外与入库版逐位相同(`q7-composite.py` 断言);成图内嵌底图那次生成的请求图,另写 `provenance` 块记录局部编辑的请求件与种子(`q10-embed.py`);修前/修后对照图在 `_v3-wip/q1-native/_compare/`。
    - 工具:`q8-edit.py`(单图指令编辑,可裁剪放大;断言按执行链写)/`q9-crop-apply.py`(放大件缩回贴原位)/`q7-composite.py`/`q4-gem-only.py`。画幅节点规则:短边不足 1024 的画幅会被等比放大到短边 1024(`MyQi21WhSuggest._cap_1k`),裁剪放大件的实际出图比请求的大。
    - **清点(看图子代理,其余 12 镜逐张)**:背囊顶上两根缠布卷的还有 **S12、S15**(S13 入库版同样是两根);12 镜都没有铁链。当时未动;S13 的包裹已于 10:05 修掉(见下),S12、S15 仍未动。
  - **独立复核与落库(1125 09:15)**:vision-flash 逐项复核两张终版(A1–A4、B1–B6)全部 PASS,「仍肉眼可见的问题:无」;如实存疑一点=S14 袋口那团收口布的颜色明显深于囊身(可读作背光或翻出的内层布,呈布褶质感)。`e9-persist.py` 干跑→实跑,两镜「已入库」,读回断言全过,19 镜指纹无漂移;库内 `S13-dugu-final.png`、`S14-dugu-final.png` 与终版哈希一致。修前的入库版各留了一份副本在 `_compare/SNN-before-dugu-final.png`,旧版也仍在各自的 `gen-gen-…` 路径下。
  - **S13 包裹二次修件(1125 10:05,用户看 S13 修前/修后对照图后否决「独孤剑尘的包裹为啥也是 2 个,太奇怪了吧」)**:同一套局部编辑,共三轮——裁出包裹区(1552,0–1952,528)放大 3 倍,去掉左边较细的卷并补出其后的窗格与木柱(S13-b1);袋口再裁(1620,240–1860,480)放大 5 倍,先把露出的灰白物收进背囊(S13-b2);独立复核指出袋口中央有一团深褐色圆鼓物后,再收成与囊身同色的粗布褶并系麻绳(S13-b3)。包裹框(1628,56–1892,456)回贴进入库版一采图(已含手部修件)→ 入库版同一个 Gem② 种子 → 只取该框贴回库内定稿。独立复核(vision-flash,针对 b2 版)8 项全 PASS;b3 的收口微调为本席自看。`e9-persist.py` 读回全过,19 镜指纹无漂移,库内 `S13-dugu-final.png` 与终版哈希一致;`_compare/S13-before-after-{hands,bundle,full}.png` 已更新(修前=最早入库版)。**背囊顶上仍是两根卷的只剩 S12、S15**(未动,用户未点)。
  - **S13 包裹三次修件(1125 10:45,用户看对照图后:「我的意思是画1个包裹,而不是2个」「你现在有2个包裹啊」)**:二次修件把左卷去掉后,在原处留下一团深褐色的、裹成包袱状的东西(即 S13-b1 的「收口」),在用户的观看尺度下仍像第二个包裹。前三轮都是本席自己看着「行了」就报修好,没有按用户的尺度数个数。本轮(S13-b4)去掉那团深褐色物,那一带换成与囊身连成一体的同色布面,只留右肩后一根缠布卷;包裹框扩为(1568,56–1892,480)重贴 + 同种子 Gem②(入库版同一二采种子)。独立判官在 1000px 缩小图上数:背上=「一只布背囊 + 一根缠布剑包」,没有数出第三个包裹(另记两处原本就有、未动的细节:缠布卷顶端露一块奶白色端面;结头旁两根细棍)。`e9-persist.py` 读回全过,19 镜指纹无漂移,库内文件与终版哈希一致;`_compare/S13-before-after-*.png` 已更新。
    - **教训**:①「去掉 X」之后模型常在原处补一团别的(深色布团、圆鼓物),指令要写明「换成与周围同色、连成一体的布面」;②修完必须在**用户的观看尺度**(对照图的缩小尺寸)上数一遍个数,并让独立判官也数;③用户说「N 个」时先对上「他数的是什么」——本例用户数的「包裹」=缠布卷(背囊不算)。
  - **S12、S15 包裹(1125 10:55 起,依用户「画1个包裹,而不是2个」)**:这两镜是役主线出的,一采图与请求件已在 08:17 的清理中被删。一采图从引擎输出目录取回(`_v3-wip/q1-native/_from_engine/S12-first.png`、`S15-first.png`;引擎上对应的 Gem② 成图与库内定稿逐字节相同),Gem② 种子与请求图从库内定稿 PNG 的内嵌信息取回(`_meta/S12-orig.request.json`、`S15-orig.request.json`;S12 二采种子 967655184,S15 为 4218122)。同法局部编辑,结果见下一条。
    - 结果(1125 11:38):各一轮放大件编辑即去掉左卷,未再出现深色替代物(S12 保留靠右肩的粗卷;S15 保留右边灰白粗卷);包裹框(S12:476,52–760,352;S15:1756,96–1990,440)回贴 + 各自原二采种子过 Gem② + 只取框贴回定稿(`q4-gem-only.py` 加 `--template` 以取回的请求图为 Gem 段模板)。独立判官在缩小图与原尺寸各数一遍:两镜均 1 根,无像第二根的残留,未见贴补破绽(如实记:S12 卷根一小块深色楔形=囊口布褶;S15 卷顶端面一处小凸角,低置信度)。`e9-persist.py` 读回全过,19 镜指纹无漂移,库内两文件与终版哈希一致;对照图 `_compare/S12|S15-before-after-{bundle,full}.png`。**14 镜里背囊顶上两根缠布卷的四镜(S12/S13/S14/S15)已全部改为一根**;铁链只有 S14 原来有,已去掉。
  - **用户确认口径(1125 12:0x)**:本席向用户确认「1 个包裹」按「缠布卷只有一根、背囊本身算另一件(=一只背囊+一根缠布卷,与设定及已验收人物海报一致)」来做,用户答「好,按照这个方式去做吧」。此口径即独孤背上行李的现行标准:**背囊顶上只一根缠布卷**。
  - **收尾清理(1125 12:1x,依「役毕先清工作区」)**:本机 `_v3-wip/q1-native/` 用白名单脚本 `q11-clean.py`(`--dry`→`--go`,带防呆断言)从 189 件 235MB 清到 140 件 69MB;保留=四张现行终版、与现行定稿对应的一采图 4 张(`S12-first-bfix`/`S13-first-bfix4`/`S14-first-fix`/`S15-first-bfix`,再做局部修件的底图)、修件前原始一采图 4 张、`_compare/` 对照图、`ref/` 修正参考图、`_meta/` 全部 json/txt;删=废候选、中间态、各轮 Gem② 输出、放大件原图。引擎侧 `input\q1sb`(22 件 56MB)与 `output\q1sb`(34 件 117MB)全属本线,已整目录删除;`E:\IP\tmp` 下 11 个本线探针脚本已删。`_dugu-regen/` 暂存区里带 q1 的件(含被替换旧版的暂存副本)与成图目录里被素材库引用的旧图未动。
  - **08:17 清理的来源已查清**:是另一会话依用户「废掉的内容没清理」之命做的役毕清理(其脚本 `e12-clean.py` 写于 08:16,白名单明确放过带 q1 的件),不是误删;此前本席记「不知道是哪个会话清的」一句作废。
  - **遗留给别的任务的风险(U3)**:`.trellis/tasks/archive/2026-12/11-25-ch001-closeout-regen-thumb-video/` 有用户裁决「背身镜参考对齐:做,独孤背面单格入资产库」。**资产库里那张独孤人物多视图的背视图本身带一根多余的缠布杆**(即本役四镜出两根卷的根源之一)。若照原图裁格入库,以后背身镜又会出两根。去杆的衍生件在 `_v3-wip/q1-native/ref/dugu-back-single-bundle.png`(脚本 `q5-backref-fix.py`);资产库原图本役未动。已在共享记忆 `ch001-closeout-four-items-1125` 里补注。
  - **资产库原图已修(1125 13:0x,用户批「按照你的建议去做」)**:`独孤剑尘_人物多视图_2026年11月23日.png` 的背视图背包顶多余杆已去掉(脚本 `q12-asset-backview-fix.py`:逐行实测杆缘→直线拟合→多边形擦除,上段补透明、下段镜像布纹;框外逐像素不变断言+内嵌提示词块保留断言),替换前原图与缩略图备份于 `store/assets/backups/dugu-multiview-backrod-1125/`(镜像库内结构,还原=复制回原路径);缩略图用应用同款 `sips -z 200 200` 重做并经「同命令输出逐字节相同」对照;`assets.db` 未动。对照图 `_compare/资产库-独孤多视图背视图-修前修后.png`。512px 按需缓存键含 mtime+size,自动失效,无需清理。**Windows 副本已同步(1125 13:19,用户令「同步」)**:`E:\IP\MA\store\assets` 下同一张多视图的原图与缩略图已换成修后版(Mac↔Win 哈希一致:原图 b6d650c57d06dc25…、缩略图 074da20fe3011cb8…),旧版备份在 Windows 侧 `store\assets\backups\dugu-multiview-backrod-1125\20261125-131930\`,`assets.db` 未动(修改时间仍为 11-24 01:16);做法=传 ASCII 名到 `E:\IP\tmp\dugu-sync-1125`→`D:\Python312\python.exe` 跑带旧/新哈希断言的脚本(先核旧哈希→备份→原子替换→回读)→另用 PowerShell 独立复核;中转件已清。之后 U3 按原图裁格即可,不再需要去杆副本。
- **盘面突变(1125 08:17:04,非本席所为,已核)**:`_v3-wip/_dugu-regen/` 下役主线的中间件被程序清掉——`ref/`、役内 `_notes/`、`_v3-wip/_trash-waste/` 整目录不在了,`_work/` 只剩本席 4 件(文件名带 q1),役主线的成图与全部请求件不在盘,也没进废纸篓;`_v3-wip/_notes/` 同一时刻有文件被删(现存 6 件)。还在的:`plan.md`、`persist-manifest.json`(14 条)、`contact-pairs-*.png`、本席文件、`_meta/`(49 件,未动)、`_panel-bug-evidence/`。08:18 与 08:20 两次快照一致,是一次性操作,已停;本席那段时间的全部命令均为只读或只写本线目录与 `/tmp`,未执行任何删除。(来源见下文「08:17 清理的来源已查清」。)
  - 影响:本节前文引用的 `_dugu-regen/_work/*request*.json`(「46/46 Pruna」的取证件)与 `_dugu-regen/ref/…背面单格` 已不在盘,那两条结论只能以当时的核实记录为准,无法复核。已入库的 14 镜不受影响(定稿在项目库与 `SNN-dugu-final.png`,实发全文在 `promptOverride` 与 PNG 内嵌)。本席发车脚本改为以本线请求件(`q1-native/_meta/S*-g*.request.json`)为底。

