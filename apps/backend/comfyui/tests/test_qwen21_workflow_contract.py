"""Qwen-Image-2.1(QwenImage2.1)工作流契约测试(09-23 制作;同日深夜扩三件;同日 PRO 件四件;同日装配子图轮改名;同日午道劫直写旧件退役删件;09-24 增 i2i 件;
1004 中文负面+cfg4 役 Phase E 全量重锚)。

1004 重锚总账(Trellis 10-04-chinese-negative-cfg4,Phase A-E):Phase A 数据层
正负拆开(daojie_bases.json 退役并入 qi21_bases.json 集中地,字段 positive/
base_text→positive_text、负面中文化、05 库降级设计规范=A4 头部声明);Phase C
[4013] 换件 MyQi21ChinesePE(drop-in 替 QwenImage21_T2IPromptRewrite,通用 t2i
静态件不换=PE_CLASS_PLUGIN 单列);Phase D 编码器/画幅建议器迁主图([4015]/
[4015N=4016]/[4018];子图六出=positive/negative 改 STRING+wh_ratio/PE启用?)
+加速子图 [7010] cfg4+[7016] 负向档位 Note;[4014] 双口化(9 槽 4 占位
wv 常量已随 1005 拆件退役删除——t2i [4014] 现为 MyQi21FinalOutput 零 widget,
双出进编码正/负向文本);美术风格底座 参数面与库逐字互锁
废止(改两件横锁 _wf_lock_a+骨架锚);数据↔库②层逐字互锁废止(改数据面
结构锚:统一立绘底座/正向零禁令/中文负面基线/多彩行);i2i/edit 件未同步轮
(Select 仍 7 值旧形,QI21_SG_SEL_WV 保留供其用)。

被测对象 = 仓库真源四件(09-23 午道劫直写旧件 qwen21-daojie 退役删除后;
09-24 增 i2i):
    comfyui/workflows/1_图片/QwenImage2.1/1_文生图/qwen21-t2i.json
    comfyui/workflows/1_图片/QwenImage2.1/1_文生图/qi21-道劫-t2i.json
    comfyui/workflows/1_图片/QwenImage2.1/2_图生图/qi21-edit.json
    comfyui/workflows/1_图片/QwenImage2.1/2_图生图/qi21-道劫-i2i.json

格式口径(09-23 取舍,引擎 v0.37 直开为最终裁判):三件为**引擎前端格式**
(nodes/links/groups + MarkdownNote + pos 布局),非桥 API 格式
(schemaVersion+graph)——桥格式画布打不开(plugin_manager._is_bridge_template
刻意不进侧栏),而设计要求横向排版/group id/MarkdownNote 使用说明,只有前端
格式能承载;布线语义从官方模板 image_qwen_image_2_1_t2i/image_edit 换算。

09-23 深夜三改造(用户拍板:PE进画布/RGBA要选项/道劫单独适配;其幂等生成器脚本
随 09-23 午道劫直写旧件退役一并删除):
  A. t2i 加「PE 提示词改写组」默认旁路——PE 专用 CLIPLoader
     (qwen3.5_9b_qwen_image_2.1_pe_t2i_bf16,type=qwen_image)→ 插件节点
     QwenImage21_T2IPromptRewrite(类名逐字)→ 核心 ComfySwitchNode(STRING)
     二选一 → TextEncodeQwenImage21.prompt(转换输入)。
  B. t2i 加「RGBA 透明开关」默认普通——双 TextEncodeQwenImage21
     conditioning(普通 vs 官方 RGBA 包裹句式)→ ComfySwitchNode
     (CONDITIONING)二选一 → KSampler.positive。
  C. 新增 daojie 直写件(以改造后 t2i 为骨架,默认直写提示词=道劫水墨国风修仙
     英文长文;DNA:ink wash/expressive brushwork/expansive negative space/
     Chinese cultivation-fantasy;零质量词)——该件 09-23 午定谳被 qi21 件
     完全取代,随本轮退役删除。

09-23 装配子图轮(用户三件令:改名+子图化+底座美化;幂等脚本
apps/build/scripts/qi21_daojie_t2i_0923.py 驱动;前代 qwen21-daojie-t2i-pro.json
与其生成器 qwen21_daojie_pro_0923.py 随本轮退役删除):
  H. 旧 pro 件(九型分层装配平铺版)改名 qi21-道劫-t2i.json 并**子图化**——
     布局学 K2-文生图-道劫.json [90] 组织法:『底座九选一+主体句+美术风格底座+
     装配链+PE 组+RGBA 开关』整体收进一个 definitions.subgraphs 子图(宿主
     [40]);外部只剩加载器/分辨率/采样/解码/保存/说明 Note 与外露件
     ([24] 主体句、[27] 装配预览)。子图外露参数:型选择控制(八级选型开关=
     宿主面板 BOOLEAN widget 输入)、主体句([24] PrimitiveStringMultiline,
     仿 K2 [50])、PE 开关/RGBA 开关(宿主面板)、分辨率([4])、seed([7])。
     子图契约(docs/comfyui-kb/子图工作流工程契约.md):groups 必带 int id、
     子图 IO 必须写 inputs[].linkIds/outputs[].linkIds、内部 links 对象格式。
  I. 九型底座常量=05 库②层「09-23 美化版」(《三国望神州》v2.2+手册词汇成文,
     纯画法零物象骨/锁质要点逐项保留/禁自造质感词与质量词);canon-json
     逐字锚废止,型名/顺序仍与 daojie_bases.json 对齐;美术风格底座常量 照旧
     逐字=库首常量(写全条款不动)。真源链:05 库→工作流常量逐字=库→本测试
     库↔工作流互锁(TestQi21SubgraphContract)。

design.md §6 七条对应:TestFilesInPlace(1)/TestLoaderTriple(2)/
TestSamplerContract(3)/TestTopology(4)/TestCanvasDiscipline(5)/
TestEditContract(6)/TestCountAnchor(7);深夜新增 TestCanvasOptions(A+B;
TestDaojieContract(C)随道劫直写旧件 09-23 午退役删除);装配子图轮新增
TestQi21SubgraphContract(H+I,取代旧 TestDaojieProContract)。
其中第 5 条的「新 schema 必需字段(schemaVersion/graph)在位」随格式取舍改为
「前端格式必需字段(nodes/links/groups)在位」——schemaVersion/graph 是桥 API
格式字段,与画布流格式互斥(混写会被侧栏当成画布件解析出错)。

09-23 布局重排轮(用户裁定:子图布局太奇葩、group 泛滥——改「从上到下=阶段
行、行内从左到右」):TestQi21SubgraphContract 新增排版断言——子图恰 4 行=
四阶段(底座常量/选型级联/装配路由/编码输出),行间 y 严格递增且净行距≥100,
行内(数据流序)x 严格递增,主图+子图节点零重叠;group 预算 子图≤2/主图≤3;
真源=生成器 qi21_daojie_t2i_0923.py 布局段(改布局禁手改 json)。

09-23 edit 核心化轮(R16,design §13;真源=幂等生成器
apps/build/scripts/qwen21_edit_core_pe_0923.py,旧 benjiyaya 手术脚本
qwen21_edit_pe_group_0923.py 随本轮退役删除——重跑会倒退回插件链):
  ① PE 链换 comfy-core 五件套(去 benjiyaya):PE CLIPLoader → StringFormat
     {a}{b}{c} 三段 chatml(a=官方 i2i 系统提示词逐字/b=原始用户词/c=
     assistant+<think> 预填)→ TextGenerate(use_default_template=false,
     temp0.7/topK20/topP0.95/minP0.05/repPen1.05/maxLength8192/seed42;
     presence_penalty=1.5 暂保待 A/B)→ RegexExtract(官方正则,dotall)
     → ComfySwitch(false=原始用户词/true=PE,默认 false)。TestEditPEContract
     重写(旧 benjiyaya 断言类目随节点退役)。
  ② QwenImage21Cache(auto)恒挂 UNETLoader→KSampler(既有,断言保留)。
  ③ 多图双通道:BatchImagesNode 合批全部(预缩后)输入图喂
     TextGenerate.image(PE 看全图);TextEncodeQwenImage21 只吃选定图。
  ④ latent 双路:PrimitiveBoolean→ComfySwitch(false=TextEncode.latent 跟随
     image_1/true=EmptyLatent 自定义,默认 false)——旧「禁 EmptyLatentImage」
     断言废止,改锁双路结构(test_latent_dual_path_switch)。
  ⑤ 输入图预缩吸收(research/14 §4-1+15 §4-4,P1 并入 R16):
     ImageScaleToTotalPixels 画布 1.5MP/参考 1.0MP(lanczos·32)。
  ⑥ 节点标题铁律(用户令):核心/第三方节点零自定义 title(本件无自研节点,
     全图无 title;test_no_custom_titles_on_core_nodes)。

0929 加速区并行化轮(Trellis 09-29-qi21-acczone-parallel;方案 B=自研单选择件
MyQi21SpeedSelect,三生成器同笔改造):道劫三件加速区=**三条完整并行支路**(直出
40 步/viggle 359 步/Fun-Acc 4 步,各支路自足 MODEL/steps 零注入)+**单一选择件**
MyQi21SpeedSelect(三 latent 槽全 lazy,check_lazy_status 只拉起选中支路——未选
支路零执行零加载);注入式开关农场全拆(t2i 10 件/i2i·edit 各 13 件:档位/比较/
开关/常量,连 [30] 档位语义一并并入选择件 combo)。断言迁移(design §8 迁移表):
默认档=选择件 combo 首项=原生出图(0929 拉齐重放裁定(用户 12:05);三件一致,与
my_nodes 节点件 DEFAULT_MODE import 互锁);T8 无负面槽/model=base 直连(绝不吃 viggle LoRA;
1016turbo 勘正:T8 臂已退役留盘,档0=官方 Turbo 臂,turbo LoRA 直挂裸底模承 base 直连语义)/
positive+latent 同源——保持;新增零真重复节点(0929 复用铁则:同 type+同上游集合+
同 widgets 不得两件)、seed 单源三用(PrimitiveInt 扇出三采样器,T8 seed 输入化=
research/05 §3 实证无例外)、steps 面板=生效值(联动机构拆除,widget 值即执行值)、
懒执行三档干跑(默认直出/档1/档2)。白名单:easy compare 三件零残留出册;
ComfySwitchNode 恒留册(子图 [141][144][157][158]/edit PE 开关 [15]/画幅双路
[20] 在用,t2i 主图恒 0 由拆净断言锁);入册 MyQi21SpeedSelect;LoRA 名白名单
([31] viggle 文件名)不变;Note tokens 随加速区新文案迁移。_assert_fullpower_steps/
_steps_resolved/_off_state_reach 随 steps 联动与 MODEL 开关机构拆除退役;
0928 黑图修复正源语义保持:直出支路 positive=双参考/i2i·edit 加速两支路=单参考
(i2i [40].positive vs positive_single;edit [6] vs [43]),照抄 t2i 统一扇出会复现
黑图——支路正源差异是硬约束(research/03 §1.3)。

纯读文件断言,零网络零引擎依赖(真前端 graphToPrompt 干跑与实弹由 e2e 层
另行验证;0929 起 my_nodes 节点件以 importlib 纯模块加载做档位表互锁,仍零
引擎进程依赖——节点件本身只 import typing)。

2026-10-01 B4 吸收件轮(Trellis 0930 B4 对拍门B absorbIf 成立:通用线三发
J1/J2/J5 全绿+G1 三格同人/G2 左正中侧右背认定):新增第五件
qwen21-sanlian-t2i.json(TE-MAN「一键三视图」形态吸收,只仿设计零拷码)=
b4 对拍直写路九件最小图(b4_duipai_run_0930.py build_graph)的画布化+说明卡
——8 执行节点恰对拍同构(加载器三件套/空潜 1536×512 直给/编码预填三联模板/
KSampler 25步cfg1/解码/保存),外加 [10] MarkdownNote 载 A5 切割警示与
p2_grid_cut.py 切割口;无 ResolutionSelector/PE 组/RGBA 开关(预设件职责
单一,ResolutionSelector 档位零涉=plan §二发1 口径)。TestSanlianContract
最小锚+TestCountAnchor 目录锚 7→8。

1001 S8 深审修复轮三锚(apps/output/s8-code-review-1001/report.md 立案
M-3/M-4/L-8,TestQi21SubgraphContract):M-3 W1收束句工作流侧值锚(键
QI21_SG_SEL_WV["W1收束句"] 曾定义零使用,句身真源=05 库 §一 0930 条主候选句,
_qi21_w1_truth 现读解析,与 RGBA 头/尾句同款断言);M-4 [140] PE 改写器出线
消费者 lazy 谓词(静态可重复:消费者槽在其自研件 INPUT_TYPES 须声明
lazy(True)+实名懒钩子,未来给 [140] 增设非懒消费者必红);L-8 蓝图↔宿主
子图定义一致性锚(definitions.subgraphs[0] 除 id 外 canonical 全等,口径与
原口径与 qi21_blueprint_sync_1001.py 幂等比较/f929798 同款;该脚本已于 10-10 删除,现只保留 canonical 除 id 断言,漂移即红)。

09-24 i2i 轮(Trellis 09-24-qi21-daojie-i2i;PRD 架构纠正:Q2-1 生修合一,
图输入即指令编辑,零 denoise 重绘):新增第四件 qi21-道劫-i2i.json(2_图生图/
新功能子夹,对标 K2 线 krea2-daojie-i2i.json 同域同式)与 TestI2IContract——
edit 骨架保留(PE-I2I 核心链[15]默认旁路/BatchImages 双通道/latent 双路/双图
预缩 1.5+1.0MP)+qi21 九型装配移植进 [40] 装配子图(MyQi21DaojieBase combo
经宿主面板「型选择」外露默认人物/美术风格底座 恒挂/RGBA 官方公式;画幅联动行不移植=
画幅随输入图);拼接次序=05 库四层口径(指令占①层位,指令即主体);LoRA 加速
槽出生自带(LoraLoaderModelOnly name 预填 viggle v0.2.1 r256 逐字(0924 换最新口径),MODEL 链开关默认
旁路),TE-Speed 槽禁入本件(节点类型白名单锁,R26.4 统一接线轮补);计数锚
6→7 联动;真源=幂等生成器 apps/build/scripts/qi21_daojie_i2i_0924.py。

09-24 R26.4 统一接线轮(任务三 R26.4;research/16 §八 D1-D5 终审定案):
t2i(qi21)与 edit 两件补 LoRA 加速槽,与 i2i 出生槽三件同构——
LoraLoaderModelOnly[31](name 预填 viggle r64 逐字,strength 0.8=0925 探针最优)+MODEL 开关
[32](false=MODEL 直连/true=LoRA)+开关源 PrimitiveBoolean[30],三件默认关;
qi21 链=[1] UNET→顶通道 Reroute(扇出两臂)→开关→[7] KSampler(t2i 无 Cache),
edit 链=[7] Cache→开关→[8] KSampler(槽插最靠近 KSampler 的 model 入口=
Cache 之后);**硬性 AC=「关闭=正常生成」**(D1 用户令:关态 MODEL 直连,
关态干跑执行图零 LoraLoader——_off_state_reach 断言);edit 件 VAE→VAEDecode
长横穿随迁顶缘 Reroute 通道([28]/[29],样板=t2i/i2i 同款,交叉审计 11=整治前
11 零新增);TE-Speed 槽三件一律不加(3c 试装已死归档,D4 终审永不装)。
新增 TestQi21SubgraphContract/TestEditContract 的 test_lora_slot_present_
and_bypassed(照 TestI2IContract 同款断言式);i2i 件零结构改动(Note 措辞
对齐:关闭=正常生成/shift_terminal=0.02/TE-Speed 归档口径)。

0925 加速与展示全量外露收窄轮(Trellis 09-25-qi21-speed-subgraph;三件生成器
qi21_daojie_t2i_0923/qi21_daojie_i2i_0924/qwen21_edit_core_pe_0923 全量改造):
W1 加速区组框收纳(方案C,主图 group 预算 3→4)/W2 t2i PE 链迁出子图([140]
QwenImage21_T2IPromptRewrite+[141] 提示词开关+画幅联动链 [151]-[158]+总闸
[180] 全迁主画布,PE 位置三件同构=均主画布;**契约冻结项**:PE 开关在主画布+
双路编码在子图(拍板③)⇒ [141]→[40]「提示词」槽回流线在几何上必有且恰 1 条
左向线(link34),test_horizontal_layout_no_vertical_tower 对该线单点豁免并钉
死端点——仿 ad22a9e 契约冻结先例)/W3 [40] 子图收窄=九型+美术风格底座+拼接+RGBA 公式+
双路编码(三行,宿主三 widget 同构 i2i)/W5 负面线=cfg=1 下数学不参与采样、
官方同构占位;PE pp=1.5 定档;[7]/[8] steps 与 [5] 空潜面板值=摆设值注明/
W6 零负区(主图+子图所有节点 pos≥40)+输出口最右(子图输出 IO 槽 x≥全子图
最大 x-50,表示法=K2-文生图-道劫 [90] 实证)→ 新增 TestCanvasNormalization0925
与三生成器自查同口径双记账;qwen21-t2i 静态官方件不适用本轮谓词(坐标原样)。

0926 裁定1 PE 开路含画布本体(用户六裁定轮):qi21 [141]/i2i [15]/edit [15]
PE 开关默认 false→**true**(画布工作流本体默认即 PE 优化,任何人打开 App 跑默认
走 PE;关=直写按图选配)——契约断言同步反转(test_pe_group_and_rgba_switch_
inside_subgraph / test_directive_occupies_subject_layer / test_edit_pe_switch_
wiring / test_all_switches_default_off),组 title 锚「默认旁路」→「默认 PE
开路」(edit/i2i),_resolve_default_string_origins 改=直写选配臂(on_false)
来源核验(默认文本=PE 运行时输出,静态不可逐字);qwen21-t2i.json 静态官方件
不在裁定范围,PE 组仍默认旁路不动。

0926 发现项3 收紧(实测失败修复轮):零负区谓词 pos≥40→**≥80**(三件主画布
本就 min=(80,80) 达标;t2i 子图 [150]=(40,240)/Reroute[171][172] y=40、i2i
子图 [150]=(40,140) 经生成器子图整体归一平移抬到 80——相对布局零变,est
间距/零重叠/行带语义不动;三生成器自查同步收紧,双记账互锁)。

0926 线不遮节点轮(用户令「工作流的美化,你只管位置,不要线与节点彼此遮盖!」):
i2i 件贝塞尔 41 点采样精判存量 13 条真遮挡全数清零(生成器 apps/build/scripts/
qi21_daojie_i2i_0924.py 优先挪位置让跨行长线走净空走廊);唯一结构不可避=i2i
子图 [143]→[144].on_true 横穿同行 [142] → 垫 Reroute[170] 拐点走行2/行3 框间
净空带(拐点不占阶段行,样板=t2i 子图 W/H 通道同款)——test_preview_and_
rgba_formula 的 [144].on_true 溯源断言同步改可穿拐点(直连 origin_id→穿
Reroute 追溯实源);其余 i2i 契约断言零改动(位置自由度本就在生成器自查侧)。
qi21-t2i 件同轮 21 条存量清零(生成器 qi21_daojie_t2i_0923.py 主画布全量重排:
蛇形联动两行/装配横排/PE 带/主链上移/加速区两行+垫脚石 Reroute[190][191][192]
+子图 [175]);契约同步三笔:test_external_wiring 的 MODEL 顶通道两臂与九型
W/H 默认臂元组改经垫脚石(语义接线不变),test_qi21_latent_fed 的 on_false
溯源同改可穿拐点(实源判定,样板=_trace_main_reroute)。

09-23 修复轮注记:脚本层 pytest 曾报「file or directory not found」——本地仓库根
同命令 collect 正常,文件运行期零 cwd 依赖(真源定位走 __file__,json 读取与
rglob 均绝对锚定);根因是执行侧以非仓库根 cwd 解析仓库相对路径,修复=调用侧
改用绝对路径寻址本文件,测试逻辑无改动。

0929 S1 命名批(Trellis 09-29-qi21-canvas-batch;用户令「[40] 标题太长做个稳定
名字」+「选择件名字不要太长表达不出干嘛的」):[40] 宿主 title 三件归一=稳定
短名「[40] 装配子图」(qi21 旧长工程笔记 title 裁短/i2i 旧无 title 补齐),子图
name 不变;三件选择件 title 同名=「出图速度选择」(edit [58] 旧零 title 落名,
被删机制细节住组框③+[10] Note=信息零丢失)。涉锚同批改:test_no_custom_
titles_on_core_nodes(edit)豁免自研 My* 件+正锁 [58] 短名(旧「本件零自研
节点」口径随并行化轮已过时);test_no_custom_titles_except_selfbuilt(i2i)
期望集+ [40] 宿主(type=子图 uuid,t2i 先例);新增 test_s1_naming_batch_0929
铁表逐字锁(宿主短名/子图 name/三件选择件同名)。生成器自查同步(三件短名
正锁;i2i #10 豁免宿主)。

2026-10-01 i2i/edit 同构集成轮(Trellis 10-01-qi21-i2i-edit-isomorphic;手术脚本
apps/build/scripts/qi21_integration_surgery_i2i_1001.py+qi21_integration_surgery_edit_
1001.py,PRD R2 契约锚重立=本文件单点串行):①R2 同名统一三件齐——i2i/edit 宿主
title+子图 name 迁「[40] 提示词类型优化子图(双击进入)」口径(ASSEMBLY_SG_NAME
分叉终结,三件同锚);②i2i=双 Select 链(28→17 节点):[152] Select①「择文合成器」
替原 [15](PE 链吃 -10槽4 裸指令,绝不吃装配全文=防环红线,map §六)→[141]
Assembly(美术风格底座迁参数面)→[153] Select②「透明包裹器」恒 pe关 替原 [162][163]
[160][161](头尾句迁参数面);Reroute 6 件消化直连;③edit=[15] ComfySwitchNode→
[152] MyQi21PromptSelect(9→9 节点件型升级,透明文本口悬空=无 RGBA 编码件);
④三自研件参数逐字锚(美术风格底座/头/尾/W1 收束句=库真源,照 t2i M-3 同款);⑤懒声明
+PE 链消费者 lazy 谓词+pe关 干跑(PE 链六件+主图 PE TE 零入集,照 t2i M-4 同款);
⑥_reach_state/_resolve_default_string_origins 增 MyQi21PromptSelect 走臂理解
(直写选配臂=装配全文槽)。

0929 S3 收装轮契约重写(Trellis 09-29-qi21-canvas-batch;用户令「三种情况都
写入自定义加速节点图」+确认「每画布恰两子图=提示词子图+加速子图」;design
D3/D4/D5/D9/D10;research/s3-qi21-daojie-t2i.md/s3-qi21-daojie-i2i.md/
s3-qi21-edit.md 三档;生成器自查谓词=契约单源,全部条款以生成器 verify 为准
重写勿双源漂移):
  A. 道劫三件 definitions.subgraphs 恰 2=[40] 道劫·装配子图(双击进入)+道劫·
     加速子图(新造,uuid 固定值幂等);主图加速块=单宿主节点(MODEL 入/LATENT 出,
     支路机构全在内);宿主 id 沿用原选择件 id(t2i[208]/i2i[190]/edit[58],D3),
     子图内选择件新分配([214]/[192]/[59],规避同号展开形);懒执行语义保持
     (MyQi21SpeedSelect 三 latent 槽全 lazy,S0 探针 A 级实证子图环境生效)。
  B. 宿主面板双控件=「速度档位」COMBO(首项=默认=原生出图,与节点件
     SPEED_MODES import 互锁)+「seed」INT(默认 0 fixed;D5 推荐案落地,
     回退案未启用);widgets_values 与子图 widgets[] 双写同值(宿主=权威值源);
     三态 RGBA 控件(qi21/i2i 宿主面板「RGBA透明」=自动默认;1001 ① 改文案=自动/true/false)随 S2 ⑤机制批
     在位——edit 无 MyQi21DaojieBase/无 RGBA 机构=不适用(research/s3-edit §3)。
  C. 边界槽契约(D4 三件差异如实记):t2i 6 入(model/positive/negative/
     latent/速度档位/seed)/i2i 7 入(+positive_single)/edit 7 入;IO linkIds
     逐项登记(含 widget 型槽,子图工程契约铁律);正源分线(i2i/edit 双参考
     positive vs 单参考 positive_single)经边界槽内聚语义零改动。
  D. 槽位(D10,0929 S4 槽位批已落地):装配子图输出槽序=「预览文本槽=最末」
     (qi21 positive/negative/width/height/最终文本;i2i positive/negative/latent/
     positive_single/prompt;宿主 outputs 同序镜像,-20 边界线/主图 src_slot/
     预览节点位随槽同批迁——qi21 [27]→(3050,2760)/i2i [28]→(5700,1800),主图
     交叉棘轮 16→13/14→12);edit 出生即带 D10 序(positive/negative/latent/
     positive_single,无预览槽=空真满足;若补预览件新槽必须最末,research/s3-edit
     §1 D10 记账)。
  E. id 作用域:主图∩加速子图=∅ 三件断言(执行展开安全);qi21 已知撞号钉死
     (main∩装配={208}=宿主 id 沿用与 S2 内部件 W1[208] 并存;装配∩加速=
     {206,207}=S2 Strip/W1 与加速 KSampler/seed,展开形 40:206 vs 208:206
     互异,生成器 research §二在档);i2i/edit 三域全 ∅。
  F. 作用域机制重写:_reach_state 改 (作用域,id) 双元组遍历(宿主节点按消费
     输出槽下钻子图、-10 边界按名冒泡回主图,面板控件止步);_switch_bool/
     _resolve_default_string_origins 同步穿边界;布局判据随生成器 S3 口径分域
     (恒向右/零负区≥80:t2i/i2i 主图+两子图全域,edit 主图+子图≥0 且子图恒向右
     =S5 终排工序;research/s3-edit §6 口径落账)。涉锚类:TestSpeedSelect
     Contract0929 迁子图版+新增恰两子图/宿主 id 沿用/面板控件/D10 槽序/edit
     新增 TestEditSubgraphContract0929;TestSamplerContract/TestTopology/
     TestCanvasDiscipline/TestEditContract/TestEditPEContract/
     TestQi21SubgraphContract/TestCanvasNormalization0925/TestI2IContract
     涉锚同批改(装配子图内部 S2 形零动,仅作用域与加速域锚随迁)。
"""
from __future__ import annotations

import json
import pathlib
import re

import pytest

# ── 真源定位 ──────────────────────────────────────────────────────

_TESTS_DIR = pathlib.Path(__file__).resolve().parent
_REPO = _TESTS_DIR.parents[3]  # tests → comfyui → backend → apps → 仓库根
_IMG_DIR = _TESTS_DIR.parent / "workflows" / "1_图片"
T2I = _IMG_DIR / "QwenImage2.1" / "1_文生图" / "qwen21-t2i.json"
QI21 = _IMG_DIR / "QwenImage2.1" / "1_文生图" / "qi21-道劫-t2i.json"
EDIT = _IMG_DIR / "QwenImage2.1" / "2_图生图" / "qi21-edit.json"
I2I = _IMG_DIR / "QwenImage2.1" / "2_图生图" / "qi21-道劫-i2i.json"
IMG2IMG = _IMG_DIR / "QwenImage2.1" / "2_图生图" / "qi21-道劫-img2img.json"  # 1009 用户新令:严格经典图生图
K2_DIR = _IMG_DIR / "krea2"
PROMPT_LIB = _REPO / "docs/prompts/Qwen-Image-2.1/05-道劫规范提示词库.md"
# 1004 Phase A 起 daojie_bases.json 退役删件(字段合并进 qi21_bases.json 集中地);
# canon 口径改读 qi21_bases.json types 前 10 条(1015 设定卡入列九型→十型;末位「自由」不入 canon)。
BASES_JSON = (_TESTS_DIR.parents[2] / "frontend/assets/studio-manuals/art_skills/daojie_ink_guofeng/json/qi21_bases.json")  # 1005 Step4:产品侧退役,测试直读真源家


def _canon_types() -> list[dict]:
    """canon 十型条目(qi21_bases.json types 前 10;1015 设定卡入列九型→十型;
    自由档=末位第 11 条不入 canon)。"""
    return json.loads(BASES_JSON.read_text(encoding="utf-8"))["types"][:10]

# img2img 不入 WORKFLOWS(1009,同 10-01 B4 吸收件口径:遍历类不动,专件专锚)——
# 遗留类按道劫三件子图形态遍历 GRAPHS,扁平件入册即误伤;TestQi21Img2ImgContract 直读文件
WORKFLOWS = {"t2i": T2I, "edit": EDIT, "qi21": QI21, "i2i": I2I}
GRAPHS = {name: json.loads(path.read_text(encoding="utf-8")) for name, path in WORKFLOWS.items()}

# 2026-10-01 B4 吸收件(独立于 WORKFLOWS 四键:遍历类不动,专件专锚)
SANLIAN = _IMG_DIR / "QwenImage2.1" / "1_文生图" / "qwen21-sanlian-t2i.json"

# 加载器三件套(bf16,MPS 主选;int8_convrot 是 CUDA 路线不用)
UNET_FILE = "qwen_image_2.1_bf16.safetensors"
CLIP_FILE = "qwen3vl_8b_bf16_heretic.safetensors"   # 0924 用户令 TE 换 Heretic 当主力(官方件保留引擎家作备胎)
VAE_FILE = "texture_fix_vae_for_qwen_image_2.1_bf16.safetensors"  # 1018 用户令:全域单 VAE,原版 qwen_image_2.1_vae_bf16 退役删除
TEXTURE_VAE_FILE = VAE_FILE  # 1018 全域切换后与 VAE_FILE 同值(兼容别名)

# PE 改写组契约(1004 Phase C 换件:自建中文 PE MyQi21ChinesePE drop-in 替插件
# QwenImage21_T2IPromptRewrite,连线槽名不变(prompt/clip);qi21 件已换件——
# 通用官方件 qwen21-t2i.json 仍持插件原件(静态官方件不动口径)
PE_CLASS = "QwenImage21_T2IPromptRewrite"  # 1005 用户令回官方件(此前 MyQi21ChinesePE)
PE_CLASS_PLUGIN = "QwenImage21_T2IPromptRewrite"  # t2i 通用官方件(未随 1004 换件)
PE_CLIP_FILE = "qwen3.5_9b_qwen_image_2.1_pe_t2i_bf16.safetensors"
# MyQi21ChinesePE(1004 前插件 QwenImage21_T2IPromptRewrite 同序 drop-in)
# widgets_values 序(节点 INPUT_TYPES 真实字段序):
# [prompt, temperature, top_p, top_k, presence_penalty, max_new_tokens, seed]
PE_PARAMS = [1.0, 0.95, 20, 1.5, 16256, 42]  # [1:7](手改态起尾带 control_after_generate=randomize)
# 1006 API版PE换装(LM Studio 27B)——qi21 [4013] 专用类与 widgets 全序
# (api_url/model/temperature/max_tokens/timeout_sec;教材=qi21_bases.json
# expand_instruction 节热读,节点内补 /no_think+肯定式纪律;服务不在=透传)
QI21_PE_CLASS = "MyQi21ApiPE"
PE_API_PARAMS = ["http://192.168.1.5:1234,http://127.0.0.1:1234", "qwen3.5-9b-uncensored-hauhaucs-aggressive,qwen3.8-27b-coder390", 0.7, 12000, 600, "关闭", "", ""]  # 1009 用户令「按建议做」:api_url/model 恢复双值——Windows 9B 主路在前,Mac 本机 27B MLX 回落在后(单点挂=裸透传脏图之治;1007夜 a2af54f2 单值收缴就此翻案,手术=qi21_t2i_pe_localfallback_1009.py)  # 1008 全量改造:第6位=thinking_effort 控件值回填快照(1007 bbeeecac 入py未回写,finding 清偿;默认关闭);末两位=两只展示框位  # 1006 批C:正/负向展示框转外部直连槽,不再占 widget 位(7值形→5值形)

# PE-I2I(edit 件)契约:0923-r16 换核心(comfy-core TextGenerate+RegexExtract,
# 去 benjiyaya 依赖;design §13/research/13 官方免插件链照抄;真源=幂等生成器
# apps/build/scripts/qwen21_edit_core_pe_0923.py,旧 benjiyaya 手术脚本随本轮退役)
PE_I2I_CLIP_FILE = "qwen3.5_9b_qwen_image_2.1_pe_i2i_bf16.safetensors"
# TextGenerate widgets_values 序(官方件实读 13 项):
# [prompt, max_length, sampling_mode, temperature, top_k, top_p, min_p,
#  repetition_penalty, seed, presence_penalty, thinking,
#  use_default_template, mtp]
# presence_penalty=1.5 暂保(benjiyaya 沿袭值;官方 v2 用 0,待 A/B 裁定后回写)
TG_PARAMS = ["", 8192, "on", 0.7, 20, 0.95, 0.05, 1.05, 42, 1.5, False, False, "auto"]
# RegexExtract 官方正则逐字(对 i2i 三字段 JSON 只抓 rewritten_prompt;dotall 免疫 think)
PE_I2I_REGEX = '"rewritten_prompt"\\s*:\\s*"(.*?)"\\s*,\\s*"wh_ratio"\\s*:'
# chatml 三段锚(a=官方 i2i 系统提示词包裹/b=原始用户词/c=assistant+<think> 预填)
CHATML_A_HEAD = "<|im_start|>system\n"
CHATML_A_TAIL = "\n<|im_end|>\n<|im_start|>user"
CHATML_C = "\n<|im_end|>\n<|im_start|>assistant\n<think>"
B_SEG = ("Put the light blue denim shirt from <image2> on the character "
         "in <image1>, keep everything else unchanged")
# 1003 样例换中国域:edit 件默认指令=道劫中文单图(m1z 实测口径逐字;i2i 仍用 B_SEG)
EDIT_ZH_SEG = ("将<image1>中人物身后的背景改为云雾缭绕的水墨远山,留白取势;"
               "人物本体、服饰、兵器与姿态保持完全不变。")
# edit 件节点 id 锚(与生成器 qwen21_edit_core_pe_0923.py 同表)
EDIT_SCALE_IDS = (16, 17)        # 输入图预缩(画布 1.5MP/参考 1.0MP)
EDIT_PSM_A_ID, EDIT_PSM_B_ID, EDIT_PSM_C_ID = 21, 400, 23  # chatml a/b/c 三段([22]→[400] 1002 ⑫)
EDIT_FMT_ID = 24                 # StringFormat {a}{b}{c}
EDIT_BATCH_ID, EDIT_TG_ID, EDIT_RX_ID, EDIT_PE_SW_ID = 25, 4013, 27, 15  # ⑫:[26]TG→[4013]
EDIT_PBM_ID, EDIT_EL_ID, EDIT_LATENT_SW_ID = 19, 4, 20  # [18]空潜→[4](1002 ⑫)
# 1001 同构集成轮:EDIT_PE_SW_ID=15 随 [15] ComfySwitchNode 退役(指令开关语义
# 并入 [152] MyQi21PromptSelect,常量存照防误用);新锚:
EDIT_SEL_ID = 4014  # MyQi21PromptSelect 最终文本合成器(1001 收编;1002 ⑫ 编号重排)
EDIT_PE_CHAIN_IDS = (21, 23, 24, 25, 4013, 27)  # PE-I2I 链([26]TG→[4013] 1002 ⑫;[4019] PE TE 迁入另锚)
# edit 件 LoRA 槽锚(09-24 R26.4 统一接线;id 同构 i2i=插在 Cache 之后最靠近
# KSampler.model 入口处)+ VAE 顶通道(R26.4 随迁)
EDIT_LORA_PB_ID, EDIT_LORA_ID, EDIT_LORA_SW_ID = 30, 7011, 32  # ⑫:LoRA [31]→[7011]
EDIT_RR_V_A_ID, EDIT_RR_V_B_ID = 28, 29

# RGBA 官方包裹句式(官方模板 Note 双源逐字:0_官方模板/image_qwen_image_2_1_t2i.json
# Note 与 qi21-edit.json Note;0927 勘案修账①:t2i/i2i 件 [160]/[161] 曾持缩写版
# 「This is an RGBA image with transparency./The image has alpha channel…」与官方
# 逐字不符而 title 谎报「逐字=官方模板」,本轮起三件统一官方逐字=下两行;旧
# research/12 答A必改1 所记「短式=正字」系误记,如实注)
RGBA_HEAD = "This is an RGBA format image with transparency."
RGBA_TAIL = "The image has an alpha channel and a transparent background."
RGBA_HEAD_ZH = "This is an RGBA image with transparency."  # 1008 用户令全英文(=head_en 官方句)
RGBA_TAIL_ZH = "The image has alpha channel and the background is transparent."

# KSampler widgets_values 序:[seed, control, steps, cfg, sampler, scheduler, denoise]
K_SAMPLER_WV = {"seed": 0, "steps": 2, "cfg": 3, "sampler": 4, "scheduler": 5, "denoise": 6}
# TextEncodeQwenImage21 widgets_values 序:[prompt, negative_prompt, resolution]
# (1025 my21fast:MyQi21FastEncode widget 序逐位同——序2 锁;两类共用本表)
TE_WV = {"prompt": 0, "negative": 1, "resolution": 2}

# qi21 件结构锚(1001 S8 R7 集成轮裁定A两件链形态;历史:id 与生成器
# qi21_daojie_t2i_0923.py 同表,09-23 总装/09-28 PE迁子图/09-29 机制批各轮沿革)
QI21_HOST_ID = 6  # 1002 ⑫ 大轮:编号重排 [40]→[6](design §1 表)
QI21_SUBJECT_ID, QI21_PREVIEW_ID = 400, 401  # 1002 ⑫:[24]→[400]/[27]→[401](提示词 400 段)
QI21_LATENT_ID, QI21_SAMPLER_ID = 4, 7010  # 1002 ⑫:[5]空潜→[4];[7]直出采样器→加速子图 [7010]
QI21_SG_BASE_ID = 4010                                              # MyQi21DaojieBase 九选一(保留件)
QI21_SG_ASM_ID = 4011                                               # MyQi21PromptAssembly 装配全文件(裁定A上游,id 沿用旧提示词开关)
QI21_SG_SEL_ID = 4014                                               # MyQi21PromptSelect 最终文本合成器(裁定A下游;id 复用画幅链已删件)
# 1004 Phase D(编码器迁出子图):[4015]/[4015N(=4016)] TextEncodeQwenImage21
# 主编码/负向编码迁主图装配块旁;[4018] MyQi21WhSuggest 画幅建议器同批迁出
# ——四件在主图,子图侧防回潮入册 QI21_SG_GONE_IDS;槽接线走 [6] 宿主出口。
# 1025 my21fast 手术:[4015] 换类 MyQi21FastEncode(单遍;负面直通正向),级联删
# [4015N(=4016)](级联删 209/4304;link17 复用改写 origin=4015.negative)——
# 负向编码 id 常量退役除籍(1025),主图 TE 收单;旧双 TE 断言随手术改单锚。
QI21_MAIN_TE_ID = 4015        # 主编码 MyQi21FastEncode(1025 换类;主图;text←[6].positive)
TE_CLASSES = ("TextEncodeQwenImage21", "MyQi21FastEncode")  # 1025 并集域(官方件存档+手术件新类)
QI21_WH_ID = 4018             # MyQi21WhSuggest 画幅建议器(主图;wh_ratio←[6] 槽4)
QI21_ACC_NOTE_ID = 7016       # 加速子图负向生效档位 Note(Phase D D6b)
QI21_SG_PE_RW = 4013                                                # API版PE MyQi21ApiPE(1006 换装;批C 九入全上下文:装配全文槽0←[4011].0)
QI21_SG_TE = QI21_MAIN_TE_ID  # 语义名随迁(10-02 单口化主编码;1004 迁主图)
# 10-02 单口化退役(双编码+输出选择闸门塌缩;防回潮=QI21_SG_GONE_IDS 在册):
#   QI21_SG_TE_RGBA=4016(RGBA编码)/QI21_SG_RGBA_SW=4017(输出选择 SwitchNode)
# 1001 用户测试批(④⑥⑦):[210] MyQi21RgbaSelect 三态件退役——透明布尔唯一来源=
# [150].透明值(型≠自由?rgba_default:面板透明覆盖),纯 BOOLEAN 跨子图边界;
# 常量 QI21_SG_RGBA_SEL 退役,防回潮并入 QI21_SG_GONE_IDS
QI21_SG_NOTE_ID = 4100                     # [140] 输入=装配全文件·装配全文 Note(Q1=B+)
QI21_SG_ASM_CLASS = "MyQi21PromptAssembly"
# 1005 ㊄ 拆双类后本常量语义=「edit/i2i 老架构择文件」(模拟器臂理解+edit 锚+
# 类加载三用途);t2i [4014] 已换 MyQi21FinalOutput(零PE槽,t2i 专用,无臂语义)
QI21_SG_SEL_CLASS = "MyQi21PromptSelect"
QI21_SG_FINAL_CLASS = "MyQi21FinalOutput"  # 1005 ㊄ t2i [4014]=最终输出件锚
QI21_SG_WH_CLASS = "MyQi21WhSuggest"
# [141]/[152] widgets_values 位序(接口面契约;1002 ⑭ 槽序重排后 widget 子序
# **不变**(连线槽前置不占 widget 位;主体句/美术风格底座 与 pe开关/透明模式/头/尾/W1
# 相对序保持),位序锚继续有效;连线槽位迁移=research/slot-map.md)
QI21_SG_ASM_WV = {"主体句": 0, "锁层A全文": 1}
# 1002 修复轮(实弹 probe 坐实):前端为全部参数型输入(含连线中的装配全文/
# PE出文 STRING 槽)建 widget 并按全序消费 widgets_values——两连线槽吃掉前 2 值
# 致整体后移错位(装载后 RGBA官方头句←W1 值;i2i [153] pe开关←头句串,执行级)。
# 修法=wv 头部 2 空串占位(7 值形);占位恒空串(防未接线 PE出文 误用占位文本)。
# 1008 结构债清偿(主会话「做」令):实例对齐类九槽声明序(负面词直写/PE负面
# 落位,i2i/edit 全件),wv=九值全序(旧 7 值两空串占位形退役;连线 target_slot
# 已随 qi21_i2i_linkslot_fix_1008.py 迁移)。
QI21_SG_SEL_WV = {"装配全文占位": 0, "负面词直写占位": 1, "PE出文占位": 2, "PE负面占位": 3,
                  "pe开关": 4, "透明模式": 5, "RGBA官方头句": 6, "RGBA官方尾句": 7, "W1收束句": 8}
# 1001 S8 R7 集成退役件(子图 28→10;防回潮):装配拼接7[130][131]+RGBA拼②[162][163]
# +常量4[110][160][161][215]+剥离[206]+W1三拼[216][207][208]+透明文本开关[209]
# +提示词开关(旧141,由装配全文件沿用)+画幅链6[153]-[158](152/151 由新件沿用/复用)
QI21_SG_GONE_IDS = [110, 130, 131, 160, 161, 162, 163, 206, 207, 208, 209,
                    215, 216, 153, 154, 155, 156, 157, 158,
                    210,  # +[210] 三态件(1001 用户测试批 ④⑥⑦:透明布尔唯一来源=[150].透明值)
                    # +10-02 单口化(双编码+闸门塌缩):[4016] RGBA编码+[4017] 输出选择
                    # (1004 注:[4016] 号已复用为主图负向编码器 [4015N],子图侧仍禁)
                    4016, 4017,
                    # +1004 Phase D(编码器/画幅建议器迁出子图,子图侧防回潮):
                    4015, 4018]
RGBA_MODES_TRIPLECT = ("自动", "true", "false")  # 1001 ① 改文案三串(「自动」=原「跟随型」;combo 真源=my_nodes 节点件)
# qi21 件 LoRA 槽锚(09-24 R26.4 补槽,id 同构 i2i;t2i 无 Cache——MODEL 上游
# 穿顶通道 Reroute 溯至 UNETLoader[1])
QI21_LORA_PB_ID, QI21_LORA_ID, QI21_LORA_SW_ID = 30, 7011, 32  # ⑫:LoRA [31]→[7011]
QI21_RR_M8A_ID, QI21_RR_M8B_ID = 20, 21   # MODEL 顶通道(R26.4 起扇出直连/LoRA 两臂)
# 0926 线不遮节点轮垫脚石(生成器同表;语义接线不变,溯源按实源判定)
QI21_RR_M8C_ID = 190                       # MODEL 顶通道垂降拐点(历史锚,件已不在图)
# 1001 S8 集成轮:子图内全部 Reroute 垫脚石历史锚(176/204/205/211-213)随
# Part-A S3B 删中继+S8 删 22 件全体退役——溯源常量废除,防回潮由
# QI21_SG_GONE_IDS 与 Reroute 恰零断言把守
# 0928 残留清创轮(照 i2i/edit 删踏脚石直连轮判据「删后交叉与线遮双不增」):t2i 主图
# 四枚删件直连([22]/[23] VAE 顶通道对→[3]→[8] 直连 link10/[199] [5]→T8 垫脚石→
# link65 直连/[202] 顶带首拐→[40]→[203] 直连 link70);[203] 实测保留(单删交叉
# 26→32(+6),与 [202] 整对删仍 +5=有真实治理功用);主图交叉实测 26 持平
QI21_RR_M10A_ID, QI21_RR_M10B_ID = 22, 23   # VAE 顶通道(历史锚,清创轮删件直连)
QI21_RR_LAT_ID = 199                        # [5]→T8 垫脚石(历史锚,清创轮删件直连)
QI21_RR_POS_A_ID = 202                      # [40].positive→T8 顶带首拐(历史锚,清创轮删件直连)
QI21_RR_POS_B_ID = 203                      # [40].positive→T8 顶带拐点(历史锚;0929 并行化轮
#                                            随正源直连拆除,gone_ids 在册防回潮)
# 0929 用户手改回灌(生成器同表):子图两枚 Reroute 删了重加成新 id(位置/接线同位);
# 宿主外露输入槽 8→4(四控件回面板);[30] 默认档 2→11 与 [179] 常量 6→359 两口径
# 已随 0929 并行化轮([30]/[179] 拆除)终结——档位语义并入选择件 combo 首项
# (0929 拉齐重放后首项=原生出图);204/205 两拐点随 Part-A S3B 删中继退役(锚废除)
# 1005 重锚:宿主恰 4 槽=正向主体句/负向主体句(纯连线槽)+型选择/PE启用?(widget
# 面板控件);clip/vae 槽随 PE TE 迁子图 [4019]+编码器迁主图退役,外露连线槽=两主体句
# 1006 批C 正名(grill Q2=改):外部槽 正向主体句/负向主体句→正向提示词/负向提示词
# (边界+宿主+[400]/[404]+[4013] 外部直连槽同名族联动)
QI21_HOST_EXPOSED_INPUTS = ["正向提示词", "负向提示词"]

# i2i 件结构锚(09-24 新增;id 与生成器 qi21_daojie_i2i_0924.py 同表——主图 id 承
# edit 骨架同表,装配子图 id 承 t2i 装配段;[6] 编码收进子图=[142],[27] 在主图
# 是 RegexExtract 故预览用新 id [28])
I2I_HOST_ID = 6
I2I_PREVIEW_ID, I2I_NOTE_ID = 401, 402
I2I_SAMPLER_ID, I2I_CACHE_ID = 7010, 9
# 0928 PE 迁子图轮:PE-I2I 七件链收进 [40] 子图(id 随迁);[15]=指令开关在子图内,
# switch 经 -10 槽7 宿主面板「PE开关」(默认 true=0926 裁定1);主图零 PE 件
I2I_PE_SW_ID = 15                 # PE-I2I 指令开关(0928 迁入 [40] 子图)
I2I_PE_CLIP_ID = 4019  # 1002 ⑬:迁入装配子图               # PE 专属 TE(主图加载器行,经宿主 pe_clip 槽一进线)
I2I_PE_A_ID, I2I_PE_C_ID, I2I_PE_FMT_ID = 21, 23, 24   # chatml a/c 段+拼装(子图)
I2I_SG_SLOT_PE_EN = 7    # 宿主面板「PE启用?」槽位(1002 ㉑ 立6;1010 三图插槽4 后移7)
I2I_PSM_B_ID = 400                 # 原始用户词/指令(①层唯一手写位,主图)
I2I_BATCH_ID, I2I_TG_ID, I2I_RX_ID = 25, 4013, 27
I2I_SCALE_IDS = (16, 17, 18)  # 输入图预缩(画布 1.0MP/参考 1.0MP;1014 定谳=画布 1.5MP
                              # 超 viggle σ稳定区随批顺修;1010 三参考扩展:
                              # 第三对参考预缩 1.0MP,与占位 LoadImage 成对旁路;
                              # id 避子图域 21/23/24/25/27=主图∩子图∅ 契约)
I2I_REF3_LOAD_IDS = (12, 505)  # 2010 三参考扩展(5→3 收口=viggle 官方 1-3 张口径);
                              # 1016 默认单参考令→2021 用户令收窄:[11] 参考图2默认
                              # 开启(双参考工作态);1022 用户令:[17] 参考预缩默认旁路
                              # (ref2 原图直进,旁路=输入直通输出不断供),旁路集=
                              # [12] 对+透明锚[505]+[17] 预缩
                              # (+1014 透明锚[505]:占位 LoadImage(mode 4 旁路同手法))
I2I_LATENT_PB_ID, I2I_EL_ID, I2I_LATENT_SW_ID = 19, 4, 20
I2I_LORA_PB_ID, I2I_LORA_ID, I2I_LORA_SW_ID = 30, 7011, 32  # ⑫:LoRA [31]→[7011]
# 1001 同构集成轮锚(手术脚本 qi21_integration_surgery_i2i_1001.py map §5.1 同表;
# 旧件锚退役:[15]指令开关/[110]美术风格底座/[130][131]装配拼接/[160][161]RGBA头尾/
# [162][163]RGBA拼②/Reroute[170][174][181]-[184]——全数收编三自研件+直连):
I2I_SG_ASM_ID = 4011     # MyQi21PromptAssembly 装配全文件(美术风格底座迁参数面 wv[1])
I2I_SG_SEL1_ID = 4014    # MyQi21PromptSelect 择文合成器①(替 [15];择文上位喂装配)
I2I_SG_SEL2_ID = 153    # MyQi21PromptSelect 透明包裹器②(替 [162][163]等四件;恒pe关)
I2I_SG_ASM_CLASS = "MyQi21PromptAssembly"
I2I_SG_SEL_CLASS = "MyQi21InstructionSelect"
I2I_SG_FINAL_CLASS = "MyQi21FinalOutput"
I2I_SG_ASM_WV = {"主体句": 2, "锁层A全文": 4}   # [141] 参数位序(组装用途轮六参数全序
                                             # =BASE/BASE负面/主体句/主体句负面/锁层A全文/
                                             # 组装用途;旧两值形 {主体句:0,锁层A全文:1}
                                             # 随新参数入列后移,以 widgets_values_named 同序)
I2I_SG_GONE_IDS = [15, 110, 130, 131, 160, 161, 162, 163,   # 收编 8 件
                   170, 174, 181, 182, 183, 184,             # Reroute 消化 6 件
                   # 10-02 单口化(双编码+双闸门塌缩,四件):
                   4016, 4017, 172, 173]
I2I_PE_CHAIN_IDS = (21, 23, 24, 25, 4013, 27)  # PE-I2I 链([26]TG→[4013] 1002 ⑫)
I2I_SG_BASE_ID = 4010
I2I_SG_TE = 4015  # 主编码·单编码独挑(10-02 单口化)
# 10-02 单口化退役(防回潮=I2I_SG_GONE_IDS 在册):
#   I2I_SG_TE_RGBA=4016(RGBA编码)/I2I_SG_RGBA_SW=4017(主路输出选择闸门)
I2I_SG_RGBA_SEL = 180                    # 0929 S2 D6:MyQi21RgbaSelect 三态件
# LoRA 加速槽(09-24 R26.4 三件统一接线:t2i/edit 补槽与 i2i 出生槽同构;
# viggle 蒸馏件已装机(r64 事实=R23 research/02;v0.2→v0.2.1=0924 用户「有最新换最新+清旧」令;
# v0.2.1→v0.3=1008 用户「LoRA 形态直接换文件」令,锚随源重锚)——name 预填逐字锚
LORA_FILE = "Qwen-Image-2.1-viggle-turbo-v0.3-6step-lora-r256.safetensors"
I2I_LORA_FILE = LORA_FILE
# 指令①层默认=中文例句(1109 并行役组装用途轮换:换装例句→人物海报句(持剑鞘五指
# 环扣持械配方役);旧 <image1>/<image2> 换装双图例句与更旧英文官方例句入史)
I2I_B_SEG = ("以画中人物为本,绘制一位筑基后期的年轻女修全身人物海报:乌黑长发半束只簪一支素银簪,"
             "墨玉色瞳仁,眉目沉静中带一点锋芒;青玉色道袍束月白腰带,足蹬青布道履;她立于山门赭石石阶"
             "最上一级,身体朝向观者、微向左转,重心落于右腿;右臂微屈,右手持剑鞘近柄端于身前,"
             "五指完全环扣剑鞘,剑身完整收在鞘中,鞘尖朝下、剑柄朝上,全身仅此一柄长剑;"
             "左手自然垂于身侧,五指放松;视线越过阶下青灰云海望向远处青绿群山,旧金色晨光自左侧斜照。")
# i2i 件全图节点类型白名单(TE-Speed 槽禁入=R26.4 统一接线轮再补;任何未知类型即红)
# 1001 同构集成轮:StringConstant/StringConcatenate 出册(收编三自研件后全图零件,
# 回潮即红);MyQi21PromptAssembly/MyQi21PromptSelect 入册(手术新立三件)
I2I_NODE_TYPE_WHITELIST = {
    "MyQi21PurposeCanvas",
    "UNETLoader", "CLIPLoader", "VAELoader", "VAELoaderKJ", "LoadImage",
    "ImageScaleToTotalPixels", "QwenImage21Cache", "LoraLoaderModelOnly",
    "PrimitiveBoolean", "PrimitiveInt", "ComfySwitchNode", "KSampler", "VAEDecode",
    "SaveImage", "MyQi21UpscaleGate", "PrimitiveStringMultiline", "StringFormat", "BatchImagesNode",
    "TextGenerate", "RegexExtract", "MarkdownNote", "easy showAnything",
    "Reroute", "EmptyLatentImage", "LazyCache", "BasicScheduler",  # 1023 E混动臂四件之二(i2i 入列)
    "MyQi21DaojieBase", "TextEncodeQwenImage21", "MyQi21FastEncode",  # 1025 my21fast 新类入册
    "MyQi21PromptAssembly", "MyQi21InstructionSelect", "MyQi21FinalOutput",
    # 0927 三档轮:T8 Fun-Acc 采样器已随 FunAcc 臂退役(1016turbo 换官方 Turbo,
    # 死条目出册);0929 并行化轮:自研选择件入册;0929 S2 ⑤机制批:自研三态件入册
    "MyQi21SpeedSelect", "MyQi21RgbaSelect",
    # 1014 viggle 官方化(照 t2i 册):官方未合并装载/9步双段链/σ表件
    "ViggleTurboLora", "SamplerCustomAdvanced", "BasicGuider", "KSamplerSelect",
    "RandomNoise", "DisableNoise", "ViggleTurboSigmas", "SplitSigmas",
    # 1016turbo 官方臂:ManualSigmas 入册(官方 σ 表逐字复现件)
    "ManualSigmas",
    # 1002 衔接批㉕:SeedVR2 放大尾档四件组入册(主图输出区;SaveImage 已在册)
    "SeedVR2LoadDiTModel", "SeedVR2LoadVAEModel", "SeedVR2VideoUpscaler",
    # 1015 紫底 P1 洗底链五件入册(core comfy_extras;根图 [5]→[506]拆α→
    # [510]阈值门→[507]SRC×[508]0→[509]回拼→[8]/[503])
    "SplitImageWithAlpha", "PorterDuffImageComposite", "JoinImageWithAlpha",
    "SolidMask", "ThresholdMask",
    # 1015 画幅按型联动:[4018] 画幅建议器(九型宽高直通+手动成对优先)
    "MyQi21WhSuggest",
    # 1117 Gem ② 分块超分链五新类入册(KSampler/LoraLoaderModelOnly 已在册;
    # 3_社区模板守卫三件+ItsGem 拼缝两件,宿主 i2i 主图平铺形)
    "GemTiledUpscale", "GemTiledUpscaleStitch", "GetImageSize",
    "ComfyMathExpression", "ImageScaleBy",
    # 1119 P3 alpha 旁路两转换件入册(MASK↔IMAGE 显式转换,防引擎剪枝 Gem 链)
    "MaskToImage", "ImageToMask",
    # 超分子图内部件(1018 终版删 A/B/C:tiled VAE 族+ESRGAN/LatentUpscale/
    # USDU 件全部出册随删,回潮即红;PrimitiveInt/ImageScaleToTotalPixels
    # 已在册;D=SeedVR2 三件已册见上)
}
# 人物系七型(库 §二:常量B 加挂型;1015 设定卡入列)
PRO_CHAR_TYPES = ("人物海报", "美宣", "人物多视图", "高清人头", "分镜剧情图", "表情差分", "设定卡")  # 0927 改名轮:三视图→多视图
# ④配色行映射(库 §一映射表;1008 用户令主体化:人物→主体,透明三型=纯角色语言零色名)
PRO_COLOR_MAP = {
    "人物海报": "主体设色配比：主体明文服装与配器主色为第一主色，以大面积稳定基底承托，中等强度色作主体层次，少量高识别色仅作点睛。",
    "场景": "主体设色配比：主体明文主色为第一主色，以大面积稳定基底承托，中等强度色作主体层次，少量高识别色仅作点睛。",
    "道具": "主体设色配比：主体明文主色为第一主色，以大面积稳定基底承托，中等强度色作主体层次，少量高识别色仅作点睛。",
    "美宣": "主体设色配比：主体明文服装与配器主色为第一主色，以大面积稳定基底承托，中等强度色作主体层次，少量高识别色仅作点睛。",
    "人物多视图": "主体设色配比：主体明文服装与配器主色为第一主色，以大面积稳定基底承托，中等强度色作主体层次，少量高识别色仅作点睛。",
    "高清人头": "主体设色配比：主体明文服装与配器主色为第一主色，以大面积稳定基底承托，中等强度色作主体层次，少量高识别色仅作点睛。",
    "分镜剧情图": "主体设色配比：主体明文服装与配器主色为第一主色，以大面积稳定基底承托，中等强度色作主体层次，少量高识别色仅作点睛。",
    "表情差分": "主体设色配比：主体明文服装与配器主色为第一主色，以大面积稳定基底承托，中等强度色作主体层次，少量高识别色仅作点睛。",
    "概念气氛图": "主体设色配比：主体明文主色为第一主色，以大面积稳定基底承托，中等强度色作主体层次，少量高识别色仅作点睛。",
    "设定卡": "主体设色配比：主体明文服装与配器主色为第一主色，以大面积稳定基底承托，中等强度色作主体层次，少量高识别色仅作点睛。",
}
# 宿主面板 widget 型子图输入(1005 重锚:恰 2 控件=型选择/PE启用?;提示词正/负=
# 纯连线槽,「透明/手动宽/手动高」随 1005 用户精简退役——透明自动跟型 rgba_default)
QI21_HOST_WIDGET_INPUTS = [
    "型选择",
]  # 1006 四轮:恰 1 控件(PE启用? 随 AI扩写恒开退役;提示词正/负=纯连线槽)
# 0928 PE 迁子图轮:画幅联动总闸[180] 退役为宿主面板 widget;冻结回流线 link34
# 随架构消灭(主图左向线恒 0,豁免不再存在);PE/联动件全数迁入 [40] 子图(id 承袭)
QI21_BASES_JSON = (_TESTS_DIR.parents[2] / "frontend/assets/studio-manuals/art_skills/daojie_ink_guofeng/json/qi21_bases.json")  # 1005 Step4:产品侧退役,测试直读真源家
# 蓝图真源(1001 S8 深审 L-8 落锚用):S5 术后宿主定义id=实例uuid 与蓝图恒定id
# 分轨;同步通道=手术脚本双刷纪律(原钦定 qi21_blueprint_sync_1001.py 已于 10-10 删除),幂等口径=
# 除 id 外 canonical 全等(见 test_blueprint_definition_matches_host_subgraph)
QI21_BLUEPRINT = _TESTS_DIR.parent / "my_nodes/subgraphs/qi21-提示词类型优化子图.json"
# 1014 透明锚轮:i2i 蓝图双侧锚用(蓝图同批双刷;基线现值 lastLinkId=216 实测)
I2I_BLUEPRINT = _TESTS_DIR.parent / "my_nodes/subgraphs/qi21-提示词类型优化子图-i2i.json"


def _nodes(graph: dict) -> dict:
    return {n["id"]: n for n in graph["nodes"]}


def _by_type(graph: dict, class_type: str) -> list[dict]:
    return [n for n in graph["nodes"] if n.get("type") == class_type]


def _widget(node: dict, index: int):
    return node["widgets_values"][index]


def _links(graph: dict) -> dict:
    return {link[0]: link for link in graph["links"]}


def _md_note_text(note: dict) -> str:
    """MarkdownNote 全文读取(组装用途轮起 i2i 双异文:短卡 widgets_values[0]
    =速查卡、长文 widgets_values_named.text=机制说明卡——历史 token 全住长文;
    t2i 双字段同文/其余件无 wvn.text 时回落 wv[0],读取面不改判读语义)。"""
    node_text = (note.get("widgets_values_named") or {}).get("text")
    if isinstance(node_text, str) and node_text:
        return node_text
    return note["widgets_values"][0]


# (_trace_main_reroute/_slot_origin/_assert_seed_input_wired 随 0929 S3 收装退役:
#  主图扁平溯源器无调用点——加速域 seed/正源/model 溯源改 -10 边界槽断言入
#  _assert_accel_subgraph(比穿 Reroute 溯源更强的域内直证);VAE 顶通道断言
#  按 TestEditContract 直接核端点)


# (_off_state_reach 随 0929 并行化轮退役:加速槽「关态」语义并入三档干跑——
#  默认档=原生出图 即零 LoRA 态,断言移交 _assert_accel_subgraph)


# ── 0929 加速区并行化轮(Trellis 09-29-qi21-acczone-parallel;方案 B=MyQi21SpeedSelect)──
# 注入式开关农场三件全拆(旧 id 锚存照退役:t2i 10 件=[30][32][177][178][179][193]
# [194][195][196][197](+[203] 垫脚石)/i2i 13 件=[30][32][164][165][166][171][172]
# [173][174][183][184][185](+[186]-[188] 垫脚石)/edit 13 件=[30][32][33][34][35]
# [38][39][40][41][42][50][51]);档位语义并入选择件 combo,steps 回归支路 widget。
# 0929 S3 收装轮(Trellis 09-29-qi21-canvas-batch D3/D4/D5):支路机构整体迁入
# 新造「道劫·加速子图」(三件 uuid 固定值幂等);支路件 id 随迁=子图独立 id 空间;
# 原主图选择件 id 原位改造=宿主(D3 id 沿用),子图内选择件新分配(让位防同号
# 展开形,生成器同表):
QI21_SAMPLER_VIG_ID, QI21_SEED_ID = 7012, 7014         # 1002 ⑫:viggle 采样器/seed 单源
I2I_SAMPLER_VIG_ID, I2I_SEED_ID = 7012, 7014
EDIT_SAMPLER_VIG_ID, EDIT_SEED_ID = 7012, 7014
# 1008 官方参数化(用户令):qi21 viggle 支路=SamplerCustomAdvanced 官方链
# (v0.3 口径:6σ 定制表逐字+BasicGuider cfg1 单正条件+euler;官方 ViggleTurboSigmas
# 以已装 KJNodes CustomSigmas 等位替用,interpolate_to_steps=0=不插值)
QI21_VIG_CHAIN = {"noise": 7017, "select": 7018, "guider": 7019, "sigmas": 7020,
                  "split": 7021, "guider_base": 7022, "noise_off": 7023,
                  "sampler_b": 7024}  # 段B euler 复用 [7018] 扇出(0929 零真重复铁则,7025 退役)
VIGGLE_OFFICIAL_SIGMAS = "1.0, 0.9375, 0.875, 0.75, 0.5, 0.25"
# 1009 用户令:qi21 直出支路挂 e-n-v-y Fix v2.0(官方域=全步数+cfg>1+真负向;
# 官方工作流口径:LoraLoaderModelOnly×1.0,20步cfg3.5;挂件不改直出档既有参数)
QI21_FIX_LORA_ID = 7026
# 1101 用户令:i2i 原生臂补挂 Fix(7044→7010,对齐 t2i 双扇出口径)
I2I_FIX_LORA_ID = 7044
# 1101 Phase2 Q1(裁定=是):edit 原生臂同补挂 Fix(7044→7010)——三件同口径,fix 服务两臂
EDIT_FIX_LORA_ID = 7044
FIX_LORA_FILE = "qwen2.1-detail-fix-2.0.safetensors"
# 1016turbo 官方臂节点表([7013] T8 随 FunAcc 臂退役):三件共件 7028 LoRA/
# 7029 BasicGuider/7030 ManualSigmas/7031 SamplerCustomAdvanced;t2i/i2i 复用
# viggle 臂噪声 7017+采样器 7018;edit 专属 7032 RandomNoise+7033 KSamplerSelect
# (edit viggle 臂塌缩形无共享件)
TURBO_CHAIN_COMMON = {"lora": 7028, "guider": 7029, "sigmas": 7030, "sampler": 7031}
# 1023 E混动臂(t2i 专属:turbo LoRA×40步simple+LazyCache 步跳缓存;实弹 341→142s=2.41×,
# 跳24/40步,漂移=换相近图;LoRA/噪声/采样器全复用既有件,新增恰四件)
# 1024 用户令「档3混动也要吃细节件」:[7028 turbo LoRA]→[7044 Fix×1.0]→LazyCache
# (Fix 补丁链插在缓存前=整段入缓存;官方域 cfg>1 之外,效果以实弹对拍为准;t2i/i2i 同批)
# 1101晚 用户令「混动不需要 turbo×1.0」:E 臂撤 turbo——Win 实弹同句同 seed 45.6s→24.8s;
# t2i 画布 E 臂改吃原生臂共享 Fix 件(7026,←mikkoani;0929 复用铁则单节点扇出,7044 删),
# i2i 画布无原生 Fix 件=E 自有 7044(←7034);E-only API 模板删 7:7028、7044 源改 7:7034
MIKKOANI_LORA_ID = 7034
# 1101 Phase1 案B(用户选定):E 尾 SCA 三件(7041/7042/7043)→单 KSampler [7045]
# cfg=4(四合一:scheduler/seed/正负向内置;正负向走边界槽,seed=[7014] 新扇出直连,
# [7017]/[7018] 仅 viggle/Turbo 臂消费=Q4 保留)。三件形=无 sigmas/guider 键
# (_assert_accel_subgraph 按键自适应);i2i/edit 画布 Phase 2 前仍五件 SCA 形(键全)
QI21_E_CHAIN = {"fix": 7026, "lazy": 7040, "sampler": 7045}
# 1218 提示词刷新(t2i/i2i 两画布同款):E 臂 [7045].negative 改吃子图内官方
# TextEncodeQwenImage21 真编码 [7050](prompt←边界「负面文本」STRING 槽,clip←边界
# clip 槽);边界 negative 槽只余原生档 [7010] 消费。edit 画布无负面词文本源,不改。
QI21_NEG_ENCODE_ID = 7050
QI21_TURBO_CHAIN = {**TURBO_CHAIN_COMMON, "noise": 7017, "select": 7018}
I2I_TURBO_CHAIN = {**TURBO_CHAIN_COMMON, "noise": 7017, "select": 7018}
# 1101 Phase2 i2i 同步落位:E 尾同 t2i 收口(fix=自有 7044,正源槽3 positive_single)
I2I_E_CHAIN = {"fix": 7044, "lazy": 7040, "sampler": 7045}
I2I_NEG_ENCODE_ID = 7050  # 1218:同 QI21_NEG_ENCODE_ID(E 臂真负向编码件)
EDIT_TURBO_CHAIN = {**TURBO_CHAIN_COMMON, "noise": 7017, "select": 7018}  # 1016edit9:并流共享(7032/7033 退役)
# 1101 Phase2 edit 收口(Q1=是):E 尾同 i2i 收口+原生臂补挂 fix(7044 服务两臂)
EDIT_E_CHAIN = {"fix": 7044, "lazy": 7040, "sampler": 7045}
QI21_XHOST_ID, QI21_XSEL_ID = 7, 7015      # 1002 ⑫:宿主 [208]→[7]/选择件 [214]→[7015]
I2I_XHOST_ID, I2I_XSEL_ID = 7, 7015
EDIT_XHOST_ID, EDIT_XSEL_ID = 7, 7015
# 1001 R2 同名统一:i2i/edit 手术随批更名,三件齐「[40] 提示词类型优化子图(双击
# 进入)」——ASSEMBLY_SG_NAME 分叉终结,两常量同值存照(旧名常量防别处引用断)
ASSEMBLY_SG_NAME = "[6] 文本提示词类型优化子图"  # 1002 ⑬ 更名
ASSEMBLY_SG_NAME_T2I = "[6] 文本提示词类型优化子图"  # 1002 ⑬ 更名
ACCEL_SG_NAME = "道劫·加速子图"
TWOPASS_SG_NAME_T2I = "道劫·二采精修子图"  # 1107 二采 Edit 修图(同尺寸)
TWOPASS_HOST_T2I = 8100
QI21_XSG_UUID = "e7b9d4a2-3c5f-4e61-8d70-9f2a5c8b4d6e"
I2I_XSG_UUID = "b3f5a1c2-9d4e-4f60-8a7b-5c6d7e8f9a0b"
EDIT_XSG_UUID = "7b1f3a92-2b5c-4d3e-8f41-6c8d9e0f1a02"
# 宿主面板控件名(=子图 widget 型 -10 槽,值序↔宿主 widgets_values;生成器
# WIDGET_INPUTS/ACCEL_WIDGET_INPUTS 同表——面板控件名即契约):
ACCEL_PANEL_CONTROLS = ["速度档位", "seed"]              # 三件加速宿主面板双控件
# 1008 用户令:qi21 加速面板增「σ表」=自由换步数(默认=6点官方表;N点表直接贴,
# ViggleTurboSigmas 按分辨率动态 shift+末位自动补 0);「插值」控件随官方件退役
# (KJNodes 专用参数,官方件无此坑);9点全turbo=近似 9 步,真摘 LoRA 双段链另令
QI21_ACCEL_EXTRA_PANEL = ["σ表"]
# 1016sigma:viggle 9 点表改官方铁律形(高端加步,尾锚 0.875/0.75/0.5/0.25 不动;
# 旧低端加步形 0.16666667/0.08333333 违官方「只在高端加删」tooltip 铁律,已废)
QI21_ACCEL_PANEL_DEFAULT = ["1.0, 0.975, 0.95, 0.925, 0.9, 0.875, 0.75, 0.5, 0.25"]
ASSEMBLY_PANEL_CONTROLS = {
    # 1001 用户测试批 Q3 序;1002 ㉑:三件「PE开关」槽撤→[4012] PrimitiveBoolean
    # 「PE启用?」外露(seed 手法=-10 widget 槽+子图内 Primitive 单源扇出)
    # 1005 ㊄ 终态重锚:提示词正/负=纯连线槽(非 widget,不入 widgets_values),
    # 透明/手动宽/高退役(透明自动跟型 rgba_default);面板 widget 恰两控
    "qi21": ["型选择", "PE启用?"],
    "i2i": ["型选择", "PE启用?", "RGBA透明", "组装用途"],  # 指令是 forceInput 连线，不占 widget 值
    "edit": ["指令"],                                    # 1126 提速手术:PE启用? 随 PE 链退役(PE 死支路整段拆除,役 11-26-local-inpaint-campaign)
}
SPEED_SELECT_CLASS = "MyQi21SpeedSelect"
STEPS_DIRECT, STEPS_VIGGLE = 40, 6     # 1002 考据轮:viggle=官方模型卡荐 6 步(旧 359 系历史值)
# D10 预览文本槽=最末(0929 S4 槽位批已落地):qi21=最终文本/i2i=prompt 均=最末槽
# (节点最底);S3 现值锁(最终文本/prompt=槽2)随 S4 翻锚退役(implement.md S4
# 「契约锚同步」,design D10 三件通用规则;edit 无预览槽=空真)。
D10_PREVIEW_SLOT_LAST = True
# 0928 黑图修复:单参考编码锚保持(edit 主图 [43];i2i 子图行4 [171]-[173] 独立 id 空间)
I2I_SG_TE1 = 171  # 单参考编码·单编码独挑 positive_single(10-02 单口化)
# 10-02 单口化退役:I2I_SG_TE1R=172(透明单图编码)/I2I_SG_TE1SW=173(单图闸门)
EDIT_TE1 = 4016  # 1002 ⑫:edit 单参考编码 [43]→[4016]
# 1016turbo 官方臂常量(FunAcc 臂退役:FUNACC_FILE/T8_CLASS 死常量随之移除,
# 历史账=git 与台账 #26「已退役留盘」)
TURBO_LORA_FILE = "qwen_image_2.1_turbo_lora_avg_rank_178_bf16.safetensors"
# 1018mikko 用户令「使用 mikkoani,默认打开」:加速子图入口单挂 mikkoani(原×1.0)
# (civitai 2470371 Qwen2.1 版;model 边界→[7034]→四扇出,三支路共吃;实测不惧蒸馏)
# 1019 用户令「改成默认 x0.8」:强度默认 1.0→0.8(六件+i2i桥模板同批,役=qi21_mikkoani_strength_1019.py)
STYLE_LORA_FILE = "qi21-mikkoani.safetensors"
STYLE_LORA_STRENGTH = 0.6
QI21_STYLE_LORA_ID = 7034
TURBO_SIGMAS = ("1.0, 0.978453, 0.95418, 0.926626, 0.89508, 0.845148, "
                "0.704534, 0.414568, 0")  # 官方 model_index sample_sigmas+模板补终止0(9元素=8步)
# 档位表真源=my_nodes 节点件 importlib 纯模块互锁(design §4:combo 列表即契约,
# /prompt 闭集硬校验,不在列表=HTTP 400;节点件零引擎依赖只 import typing):
# 1002 ⑱:FUNACC 提首=默认(用户新令「默认是 Fun-Acc 加速」推翻 0929 拉齐重放
# 裁定;档号随新序理顺=序位号 0/1/2,旧串→新串映射=任务档 research/slot-map.md
# §5),三画布 widgets_values 必=DEFAULT_MODE(工作流迁移波次落地)。
import importlib.util as _ilu

_spec = _ilu.spec_from_file_location(
    "my_qi21_speed_select_contract_interlock",
    _TESTS_DIR.parent / "my_nodes" / "nodes" / "my_qi21_speed_select.py")
_speed_mod = _ilu.module_from_spec(_spec)
_spec.loader.exec_module(_speed_mod)
SPEED_MODES = _speed_mod.SPEED_MODES
DEFAULT_MODE = _speed_mod.DEFAULT_MODE
SPEED_SLOT_OF = dict(SPEED_MODES)
# 档位串按槽名反查(1002 ⑭⑱ 起 combo 序=Turbo/Direct/viggle,旧位置解包
# (MODE_DIRECT, MODE_TURBO, MODE_VIGGLE=…) 会错位拿串——语义名恒按槽锚定)
MODE_TURBO = next(m for m, s in SPEED_MODES if s == "latent_turbo")
MODE_DIRECT = next(m for m, s in SPEED_MODES if s == "latent_direct")
MODE_VIGGLE = next(m for m, s in SPEED_MODES if s == "latent_viggle")
MODE_E = next(m for m, s in SPEED_MODES if s == "latent_e")  # 1023 E混动档(1101-1108 任默认)
MODE_P = next(m for m, s in SPEED_MODES if s == "latent_p")  # 1108 ⑦PrunaAI 档(t2i 默认)
# 1017 增档令(型名信号穿界):首项=默认=「自动 · 按型」——型名∈{设定卡,美宣,概念气氛图}→
# 原生出图,其余含空→Turbo(路由表单一真源=节点件 resolve_slot;本令再推翻
# 1002/1016「首项=Turbo 8步」口径,历史账不改写,以此为准)。自动档无固有槽
# (SPEED_MODES 槽位记 None、_SLOT_OF 过滤),_reach_state/_assert_accel_subgraph
# 经 _resolve_auto_mode 按装配宿主「型选择」面板现值解析到具体档再走槽。
MODE_AUTO = _speed_mod.AUTO_MODE
AUTO_GEAR = MODE_AUTO               # 显示名常量(与两 fire/文档同串;含 U+00B7 与双侧空格,锁码位)
# 1017 型名信号穿界接线真源(六值;手术脚本 apps/build/scripts/qi21_typespeed_
# t2i_1017.py / qi21_typespeed_i2i_1017.py 同表):root=根线 [6] 型名出→[7] 型名入;
# spd_inner=加速子图内线 -10 边界→[7015] 槽4;asm_inner=装配子图内线 [4010] 槽5
# →-20 边界出(「型名」出=base 入参原值直通,单扇出)。
TYPE_WIRE_OF_1017 = {
    "qi21": {"root": (4410, 6, 4, 7, 4), "spd_inner": (4411, -10, 6, 7015, 4),  # 1109 σ表槽摘除,型名 7→6
             "asm_inner": (347, 4010, 5, -20, 4)},
    "i2i": {"root": (4412, 6, 4, 7, 5), "spd_inner": (4413, -10, 8, 7015, 4),
            "asm_inner": (286, 4010, 5, -20, 4)},
}
# 1002 R2 修复轮(F3):edit 件默认档曾回退原生出图——Fun-Acc×edit 实弹两独立
# seed(3008/3009)均全透空白图(1.58M 像素全透 33KB,status=success 静默坏图;
# 同拓扑 viggle seed3010/原生出图 seed3011 均绿)=Fun-Acc PDD 系 t2i 描述文
# 蒸馏头,对 edit 指令式改图文本分布外崩溃,档位结构性白图(节点/接线层不可
# 修);⑱「i2i/edit 默认档同改 Fun-Acc」之 edit 推广就此回退(⑱ 用户原令只点
# t2i=my_qi21_speed_select.py:32 引文;t2i/i2i 默认仍=DEFAULT_MODE)。
# ── 1003 翻案轮:PE 开×Fun-Acc=绿(m1z 真图 250s)→edit 默认档回 MODE_FUNACC。
# ── 1016turbo 换臂:FunnyAcc→官方 Turbo(avg_rank_178 LoRA 8步 cfg1),edit
# 默认档=MODE_TURBO 承位(单参考正源沿 0928 域;PE 关系待实弹闸)。
# ── 1101 用户令「qi21-edit 也要默认使用 3 · 混动 40步+缓存 加速」:edit 入
# 1101 域翻档3(E 臂五件补注入画布内嵌子图;历史账不改写)。
EDIT_DEFAULT_MODE = MODE_P  # 1108 拉齐令:edit 亦档4(⑦臂已入列)
# 三件默认档分域表(单一真源;1101 用户令:t2i/i2i/edit 默认改「3 · 混动 40步+缓存」
# ——替换 Turbo(1021 令废止;edit 同批入列);历史账不改写:1017 自动档令/
# 1018 全件 Turbo 令均留档)——
# test_three_files_default_mode_consistent / test_accel_panel_controls_present_0929 共用
DEFAULT_MODE_OF = {"qi21": MODE_P, "i2i": MODE_P, "edit": EDIT_DEFAULT_MODE}  # 1108 拉齐令:三件默认=档4 PrunaAI(⑦臂已铺全)
# 0929 并行化 Note 加速区段共用 tokens(三件 Note 均含;文案真源=三生成器 NOTE 段;
# 1016turbo 换臂:T8 类名/FUNACC_FILE/插件生态 token 随 FunAcc 臂退役出组)
PARALLEL_NOTE_CORE_TOKENS = (
    "check_lazy_status", "用户手动权威", "懒执行",
    "依赖警示", "降级", "shift_terminal=0.02", "TE-Speed",
)
# 1016turbo 官方臂 Note tokens(三件 Turbo 段均含)
TURBO_NOTE_TOKENS = (
    TURBO_LORA_FILE, "avg_rank_178", "ManualSigmas",
)
# qi21 件 Note 加速区段(0929 S3 双子图文案;[214]=子图内选择件/[208]=加速宿主;
# 1002 ⑱ 默认档 token 随档序重排改 Fun-Acc,Note 文案随工作流迁移波次同步;
# 1008 用户新令:道劫本件默认改 viggle——token 拆「全局出厂首项」与「本件默认」两截;
# 1017 增档令:两截 token 换「自动 · 按型」(1008-1016 Turbo 首项口径随令翻篇))
QI21_PARALLEL_NOTE_TOKENS = (
    *PARALLEL_NOTE_CORE_TOKENS, *TURBO_NOTE_TOKENS,
    "MyQi21SpeedSelect", "[7]", "[7015]", "[7012]", "[7014]",
    "全局首项=「0 · Turbo 8步」", "本件默认=「0 · Turbo 8步」", "seed 单源", "真实生效", "并行四支路",
    "LazyCache", "混动 40步+缓存",
    "速度档位", "双子图",
)
# i2i 件 Note 加速区段(0929 S3 收装;i2i 家风=选择件/seed 以名示人不带 id 号,
# 仅支路采样器 [189] 带 id;宿主 [190];1017 增档令 token 随 i2i Note 现句:
# R5 一体句「首项=…=全局出厂默认=本件默认」,与 t2i 拆两截的句式不同如实锚)
I2I_PARALLEL_NOTE_TOKENS = (
    *PARALLEL_NOTE_CORE_TOKENS, *TURBO_NOTE_TOKENS,
    "MyQi21SpeedSelect", "[7]", "[7012]",
    "全局首项=「0 · Turbo 8步」,本件默认=「0 · Turbo 8步」",
    "seed 单源", "零摆设值", "复用铁则", "分线直入", "LazyCache", "混动 40步+缓存",
    "单参考正源", "崩纯黑", "唯一色=1", "positive_single", "[173]", "零改动",
    "速度档位", "加速子图",
)
# edit 件 Note 加速区段(0929 S3 收装;[58]=宿主/[59]=子图内选择件/[57]=seed;
# 1002 R2 修复轮:默认档 token 改「本件默认=原生出图」+白图警示锁在场——F3
# Fun-Acc×edit 两 seed 全透空白,默认档回退,0 档保留可选但 Note 点名勿用)
EDIT_PARALLEL_NOTE_TOKENS = (
    *PARALLEL_NOTE_CORE_TOKENS, *TURBO_NOTE_TOKENS,
    "MyQi21SpeedSelect", "[7]", "[7015]", "[7012]", "[7014]",
    "首项", "本件默认=「0 · Turbo 8步」", "Fun-Acc×edit 白图警示",
    "一处改三支路同步", "面板值=生效值",
    "单参考正源", "崩纯黑", "唯一色=1", "[4016]", "零改动",
    "速度档位", "加速子图",
)


# ── 0929 S3 作用域机制(双子图后三域 id 非全局唯一——qi21 装配∩加速={206,207}
#    在档;一切定位按 (作用域, id):作用域=None 主图,否则子图 uuid)───────────

def _sgs(graph: dict) -> list[dict]:
    return graph.get("definitions", {}).get("subgraphs", [])


def _sg_by_name(graph: dict, needle: str) -> dict:
    hits = [sg for sg in _sgs(graph) if needle in sg["name"]]
    assert len(hits) == 1, \
        f"应恰 1 个名含 {needle!r} 的子图,得 {[sg['name'] for sg in _sgs(graph)]}"
    return hits[0]


def _asg(graph: dict) -> dict:
    """[40] 装配子图(0929 S3 D9:三件齐——edit 装配段收装出生即子图)。
    1001 R2 同名统一:三件齐「提示词类型优化子图」(t2i S1 先行,i2i/edit
    同构手术随批);按图内实存名自适应锚定(needle 兜底旧名=容旧档读入)。"""
    names = [sg["name"] for sg in _sgs(graph)]
    needle = ("提示词类型优化子图"
              if any("提示词类型优化子图" in n for n in names) else "装配子图")
    return _sg_by_name(graph, needle)


def _xsg(graph: dict) -> dict:
    """道劫·加速子图(0929 S3 D3 新造)。"""
    return _sg_by_name(graph, "加速子图")


def _sg_nodes(sg: dict) -> dict:
    return {n["id"]: n for n in sg["nodes"]}


def _sg_links(sg: dict) -> dict:
    return {l["id"]: l for l in sg["links"]}


def _host_of(graph: dict, sg: dict) -> dict:
    host = next((n for n in graph["nodes"]
                 if n.get("properties", {}).get("subgraph") == sg["id"]), None)
    assert host is not None, f"子图 {sg['name']!r} 缺宿主节点(properties.subgraph)"
    return host


def _panel_value(graph: dict, sg: dict, control: str):
    """宿主面板控件值(0929 机制:宿主 widgets_values ↔ 子图 widget 型 -10 槽
    同序双写,宿主=权威值源;控件名真源=生成器 WIDGET_INPUTS/ACCEL_WIDGET_INPUTS,
    本测试 ACCEL_PANEL_CONTROLS/ASSEMBLY_PANEL_CONTROLS 同表互锁)。"""
    wf_name = next(k for k, g in GRAPHS.items() if g is graph)
    controls = (ACCEL_PANEL_CONTROLS if sg["name"] == ACCEL_SG_NAME
                else ASSEMBLY_PANEL_CONTROLS[wf_name])
    assert control in controls, \
        f"{wf_name} 面板控件 {control!r} 不在契约控件表 {controls}"
    wvs = _host_of(graph, sg)["widgets_values"]
    idx = controls.index(control)
    return wvs[idx] if idx < len(wvs) else None  # 2005 用户精简控件面


def _switch_bool(graph: dict, sg: dict | None, nodes: dict, links: dict, node: dict) -> bool:
    """ComfySwitchNode 有效布尔(0929 S3 作用域版):switch 槽连线→-10 边界面板
    控件(按名冒泡宿主 widgets_values,如装配子图 [141]/[157] PE开关/画幅联动)
    或同域 PrimitiveBoolean 源(可穿 Reroute,如主图画幅 [19]);否则本件 widget
    (如 [144] RGBA 开关 switch←MyQi21RgbaSelect 节点输出——运行时值,静态落回
    自身默认 false=自动+非四型口径,与生成器三态默认一致)。"""
    lid = node["inputs"][2].get("link")
    if lid is not None and lid in links:
        l = links[lid]
        if sg is not None and l["origin_id"] == -10:
            return bool(_panel_value(graph, sg, sg["inputs"][l["origin_slot"]]["name"]))
        oid = l[1] if isinstance(l, list) else l["origin_id"]
        if oid in nodes:
            src = nodes[oid]
            while src["type"] == "Reroute":
                rl = links[src["inputs"][0]["link"]]
                src = nodes[rl[1] if isinstance(rl, list) else rl["origin_id"]]
            if src["type"] == "PrimitiveBoolean":
                # 1002 ㉑ seed 手法:[4012]『PE启用?』value 槽接 -10 面板槽——
                # 执行真值=面板投影(节点自身 wv=未连线兜底,非权威);冒泡面板值
                vin = next((i for i in src.get("inputs", [])
                            if i.get("name") == "value"), None)
                if vin is not None and vin.get("link") is not None:
                    vl = links[vin["link"]]
                    v_oid = vl[1] if isinstance(vl, list) else vl["origin_id"]
                    if v_oid == -10:
                        v_slot = (vl[2] if isinstance(vl, list) else vl["origin_slot"])
                        return bool(_panel_value(
                            graph, sg, sg["inputs"][v_slot]["name"]))
                return bool(src["widgets_values"][0])
    return bool(node["widgets_values"][0])


def _select_pe_on(graph: dict, sg: dict | None, nodes: dict, links: dict,
                  node: dict) -> bool:
    """MyQi21PromptSelect pe开关 有效布尔(1001 同构集成轮;家法同 _switch_bool):
    pe开关槽(inputs[0],名寻址)连线→-10 边界面板控件(按名冒泡宿主 widgets_values)
    或同域 PrimitiveBoolean 源(可穿 Reroute);否则本件 widget(wv[0],如 i2i [153]
    恒 pe关=纯包裹器)。"""
    inp = next((i for i in node["inputs"] if i.get("name") == "pe开关"), None)
    if inp is None:
        # 1015 新前端序列化:widget-only 槽剥离 inputs[](如 i2i [153] 纯包裹器)
        # ——落回本件 widget 值(新格式 widgets_values_named 按名,旧格式 wv[0])
        named = node.get("widgets_values_named") or {}
        if "pe开关" in named:
            return bool(named["pe开关"])
        return bool(node["widgets_values"][0])
    lid = inp.get("link")
    if lid is not None and lid in links:
        l = links[lid]
        if sg is not None and l["origin_id"] == -10:
            return bool(_panel_value(graph, sg, sg["inputs"][l["origin_slot"]]["name"]))
        oid = l[1] if isinstance(l, list) else l["origin_id"]
        if oid in nodes:
            src = nodes[oid]
            while src["type"] == "Reroute":
                rl = links[src["inputs"][0]["link"]]
                src = nodes[rl[1] if isinstance(rl, list) else rl["origin_id"]]
            if src["type"] == "PrimitiveBoolean":
                # 1002 ㉑ seed 手法:[4012]『PE启用?』value 槽接 -10 面板槽——
                # 执行真值=面板投影(节点自身 wv=未连线兜底);先冒泡面板值
                vin = next((i for i in src.get("inputs", [])
                            if i.get("name") == "value"), None)
                if vin is not None and vin.get("link") is not None:
                    vl = links[vin["link"]]
                    v_oid = vl[1] if isinstance(vl, list) else vl["origin_id"]
                    if v_oid == -10:
                        v_slot = (vl[2] if isinstance(vl, list) else vl["origin_slot"])
                        return bool(_panel_value(
                            graph, sg, sg["inputs"][v_slot]["name"]))
                return bool(src["widgets_values"][0])
    return bool(node["widgets_values"][0])


def _lazy_arm_slots(graph: dict, sg: dict | None, nodes: dict, links: dict,
                    node: dict) -> list[int] | None:
    """择臂槽位(1001 同构集成轮):MyQi21PromptSelect 按 pe开关 只拉选中臂——
    pe开=PE出文(lazy)/pe关=装配全文槽(直写选配臂);pe关时 PE 链零入执行图。
    返回 None=非本件(调用方走 ComfySwitch/全槽口径)。"""
    if node["type"] not in (QI21_SG_SEL_CLASS, I2I_SG_SEL_CLASS):
        return None
    raw_slot = "原始指令" if node["type"] == I2I_SG_SEL_CLASS else "装配全文"
    want = "PE出文" if _select_pe_on(graph, sg, nodes, links, node) else raw_slot
    return [i for i, inp in enumerate(node.get("inputs", []))
            if inp.get("name") == want]


def _resolve_auto_mode(graph: dict, mode: str) -> str:
    """1017 自动档解析:「自动 · 按型」×装配宿主「型选择」面板现值→具体档串。

    路由表单一真源=节点件 resolve_slot(型名∈{设定卡,美宣,概念气氛图}→原生出图,其余
    含空→Turbo;型名信号真源=装配宿主「型选择」面板值——[4010]「型名」出=
    base 入参原值直通,面板即信号)。非自动档原样返回,未知档交调用方
    assert(combo 闭集互锁)。_reach_state/_assert_accel_subgraph 共用本函数,
    干跑与档位断言两路零漂移(家法同节点件 check_lazy_status/select 共用
    resolve_slot)。"""
    if mode != MODE_AUTO:
        return mode
    tn = _panel_value(graph, _asg(graph), "型选择")
    slot = _speed_mod.resolve_slot(MODE_AUTO, tn)
    return next(m for m, s in SPEED_MODES if s == slot)


def _reach_state(graph: dict, save_id: int,
                 mode_override: str | None = None) -> set[tuple]:
    """执行集(SaveImage 回溯;0929 S3 作用域版,返回 (作用域, id) 双元组集合:
    作用域=None 主图,否则子图 uuid)。懒/开关语义:
    - MyQi21SpeedSelect:只回溯选中档 latent 槽(check_lazy_status 子图环境同款
      生效,S0 探针 A 级实证);mode_override=运行态切档模拟(档位字符串取自
      节点件 SPEED_MODES 真源);
    - MyQi21PromptSelect(1001 同构集成):按 pe开关 只回溯选中臂——pe开=PE出文
      (lazy)/pe关=装配全文槽;pe关干跑=PE 链零入执行图(i2i/edit 懒执行静态锚);
    - ComfySwitchNode:只回溯选中臂(_switch_bool 作用域解析);
    - 宿主节点:按被消费输出槽下钻子图(宿主 outputs 与子图 outputs 同序对齐),
      子图内回溯到的被消费 -10 边界槽按名冒泡回宿主同名输入槽再回主图上游;
      面板控件槽(宿主无连线)止步=面板值即真相,无主图上游。"""
    subs = {sg["id"]: sg for sg in _sgs(graph)}
    m_nodes, m_links = _nodes(graph), _links(graph)

    def push_main_origin(oid: int, oslot: int, stack) -> None:
        onode = m_nodes[oid]
        if onode.get("properties", {}).get("subgraph") in subs:
            stack.append((None, oid, oslot))      # 宿主:带被消费输出槽
        else:
            stack.append((None, oid, None))

    reach: set[tuple] = set()
    stack = [(None, save_id, None)]
    while stack:
        scope, nid, host_out = stack.pop()
        key = (scope, nid, host_out)
        if key in reach:
            continue
        reach.add(key)
        if scope is None:
            node = m_nodes[nid]
            sg = subs.get(node.get("properties", {}).get("subgraph"))
            if sg is not None:
                # 宿主下钻:子图 outputs 与宿主 outputs 同序(结构断言另锁)
                for lid in sg["outputs"][host_out].get("linkIds") or []:
                    stack.append((sg["id"], _sg_links(sg)[lid]["origin_id"], None))
                continue
            if node["type"] == SPEED_SELECT_CLASS:
                mode = (mode_override if mode_override is not None
                        else node["widgets_values"][0])
                mode = _resolve_auto_mode(graph, mode)   # 1017:自动档按「型选择」面板解析
                slot = SPEED_SLOT_OF.get(mode)
                assert slot is not None, f"未知加速档位 {mode!r}(combo 闭集互锁漂移)"
                inp = next((i for i in node["inputs"] if i.get("name") == slot), None)
                if inp is not None and inp.get("link") is not None:
                    push_main_origin(m_links[inp["link"]][1], m_links[inp["link"]][2], stack)
                continue
            arm = _lazy_arm_slots(graph, None, m_nodes, m_links, node)
            slots = (arm if arm is not None else
                     [1 if _switch_bool(graph, None, m_nodes, m_links, node) else 0]
                     if node["type"] == "ComfySwitchNode" else range(len(node.get("inputs", []))))
            for si in slots:
                lid = node["inputs"][si].get("link")
                if lid is not None and lid in m_links:
                    push_main_origin(m_links[lid][1], m_links[lid][2], stack)
        else:
            sg = subs[scope]
            i_nodes, i_links = _sg_nodes(sg), _sg_links(sg)
            node = i_nodes[nid]
            host = _host_of(graph, sg)
            if node["type"] == SPEED_SELECT_CLASS:
                mode = (mode_override if mode_override is not None
                        else node["widgets_values"][0])
                mode = _resolve_auto_mode(graph, mode)   # 1017:自动档按「型选择」面板解析
                slot = SPEED_SLOT_OF.get(mode)
                assert slot is not None, f"未知加速档位 {mode!r}(combo 闭集互锁漂移)"
                inp = next((i for i in node["inputs"] if i.get("name") == slot), None)
                if inp is not None and inp.get("link") is not None:
                    stack.append((scope, i_links[inp["link"]]["origin_id"], None))
                continue
            arm = _lazy_arm_slots(graph, sg, i_nodes, i_links, node)
            slots = (arm if arm is not None else
                     [1 if _switch_bool(graph, sg, i_nodes, i_links, node) else 0]
                     if node["type"] == "ComfySwitchNode" else range(len(node.get("inputs", []))))
            for si in slots:
                lid = node["inputs"][si].get("link")
                if lid is None or lid not in i_links:
                    continue
                l = i_links[lid]
                if l["origin_id"] == -10:
                    bname = sg["inputs"][l["origin_slot"]]["name"]
                    hi = next((i for i in host["inputs"] if i["name"] == bname), None)
                    if hi is not None and hi.get("link") is not None:
                        push_main_origin(m_links[hi["link"]][1], m_links[hi["link"]][2], stack)
                    continue
                stack.append((scope, l["origin_id"], None))
    return reach


def _reach_has(reach: set[tuple], scope_key: str | None, nid: int) -> bool:
    """执行集成员判定(宿主条目带被消费输出槽第三元,按 (作用域,id) 前两元匹配)。"""
    return any(s == scope_key and n == nid for s, n, _ in reach)


def _assert_no_true_duplicates(graph: dict, name: str) -> None:
    """0929 复用铁则谓词(设计 §5.1,与三生成器自查 6d/⑨ 同口径双记账):
    同 type+同 widgets 值+同上游集合{(origin_id, origin_slot, 输入名)}的两节点
    =真重复;主图/子图分域各自跑(子图上游以 origin_id/origin_slot 归一,同域可比;
    -10 伪源照计)。两 KSampler(40步 base 链/359步 LoRA 链)steps 与 model 上游
    均不同=并行支路本体,非真重复(design §5.3 预答检查官)。"""
    scopes = [("主图", graph["nodes"], {l[0]: l for l in graph["links"]})]
    for sg in graph.get("definitions", {}).get("subgraphs", []):
        scopes.append((f"子图[{sg['name'][:12]}…]", sg["nodes"],
                       {l["id"]: l for l in sg["links"]}))
    for scope, scope_nodes, scope_links in scopes:
        seen: dict[tuple, int] = {}
        for n in scope_nodes:
            if n.get("mode") == 4:
                continue  # 旁路件零进执行图(1010 五参考占位族),复用铁则管执行图
            ups = []
            for inp in n.get("inputs", []):
                lid = inp.get("link")
                if lid is not None and lid in scope_links:
                    l = scope_links[lid]
                    oid = l["origin_id"] if isinstance(l, dict) else l[1]
                    oslot = l["origin_slot"] if isinstance(l, dict) else l[2]
                    ups.append((oid, oslot, inp.get("name")))
            key = (n["type"], json.dumps(n.get("widgets_values"), ensure_ascii=False),
                   frozenset(ups))
            assert key not in seen, (
                f"{name} {scope} 真重复节点: [{seen[key]}] 与 [{n['id']}] 同 type/同上游/"
                f"同 widgets(0929 复用铁则:共享源单节点扇出,零真重复)")
            seen[key] = n["id"]


def _assert_accel_subgraph(graph: dict, name: str, *, xsg_uuid: str, host_id: int,
                           sel_id: int, ks_direct: int, ks_viggle: int, lora_id: int,
                           turbo_chain: dict, seed_id: int, save_id: int,
                           model_src_id: int, latent_src_id: int,
                           pos_direct: str, pos_accel: str,
                           boundary_inputs: list, host_inputs: list,
                           te1_asg: int | None = None,
                           default_mode: str = MODE_TURBO,  # 1018 用户令:全件默认=Turbo
                           pruna_chain: dict | None = None,  # 1108 ⑦PrunaAI 臂(t2i 专属)
                           note_id: int | None = None,
                           ks_cfgs: tuple = (1, 1),
                           viggle_class: str = "KSampler",
                           lora_class: str = "LoraLoaderModelOnly",
                           viggle_chain: dict | None = None,
                           panel_extra: tuple = (),
                           vig_pos_asg: int | None = None,  # 1014 i2i:viggle 档正源编码=主编码(懒干跑断言切换)
                           direct_lora: int | None = None,
                           vig_fix_lora: int | None = None,
                           style_lora: int | None = None,  # 1018inkling:入口风格件 [7034]
                           e_chain: dict | None = None,  # 1023 E混动臂(t2i 专属;i2i/edit 不传)
                           e_neg_encode: int | None = None,  # 1218:E臂真负向编码件(t2i/i2i 传;edit 无负面词文本源不传)
                           e_neg_ref_slots: tuple = (),  # 1219:i2i 画布 7050 镜像正向编码参考图/vae 的边界槽名(image_1,image_2,vae)
                           banned_main_types: tuple = (), gone_main_ids: tuple = ()):
    """0929 S3 收装轮·加速子图三件同构契约(prd 问题④/design D3/D4/D5;
    research/s3-qi21-*.md 三档;生成器自查谓词=契约单源,条款以生成器 verify 口径):

    - 恰 1 个加速子图(uuid=生成器 ACCEL_SG_UUID 固定值幂等);宿主=原选择件
      原位改造(id 沿用 D3):type/properties.subgraph=uuid、title=「加速子图」、
      宿主 outputs 与子图 outputs 同序对齐(reach 下钻口径);
    - 边界槽序逐字锁(D4 三件差异如实记):boundary_inputs=(槽名,型) 全列;
      宿主输入=host_inputs(连线槽+widget 型槽,i2i/edit 全列形态/t2i 仅连线槽
      形态);面板双控件=速度档位+seed(widgets_values 与子图 widgets[] 双写同值,
      宿主=权威值源,widgets_values_named 具名镜像);默认档=default_mode
      (分域:qi21/i2i=MODE_AUTO(1017 增档令「自动 · 按型」,干跑前经
      _resolve_auto_mode 按装配宿主「型选择」面板解析生效档)/edit=
      EDIT_DEFAULT_MODE(1101 翻 MODE_E 档3混动承位;1016turbo 承位与 1003
      翻案两笔旧口径留档));
    - 机构 census=三支路(直出 KSampler40/LoRA1.0→viggle/官方 Turbo 臂 7028-7031,
      1016edit9 后噪声/采样器并流共享(7032/7033 退役);件数随形:t2i 22(1101 Phase1
      案B:E 尾 SCA 三件删+KSampler[7045] 入,fix=原生臂共享[7026])/i2i 22(1101 Phase2
      同构;fix=自有 7044←7034)/edit 21(1101 Phase2 同构+Q1 原生臂补挂 fix;无 7016 Note))+seed 单源
      +选择件;选择件 wv=[default_mode] 且 mode←-10 速度档位槽(面板外露);
      Turbo 臂 BasicGuider 纯正向无 negative 口/model=-10 model 槽边界直连挂 [7028]
      turbo LoRA(绝不与 Fix/viggle LoRA 串联)/positive=加速支路
      正源槽/seed=widget 转输入;KSampler steps=面板生效值+cfg1/euler/simple/
      denoise1+seed 单源;LoRA name 白名单逐字/strength0.8/扇出恰一线只喂
      viggle 支路;seed PrimitiveInt(0,fixed) value←-10 seed 槽,扇出恰三线;
    - 主图拆净:主图零 banned_main_types(支路机构全在子图)+旧注入式件
      gone_main_ids 不在主图;
    - 零真重复(三域分域,0929 复用铁则);
    - 懒执行三档干跑(作用域遍历,S0 探针 A 级=子图环境同款生效):默认态=
      生效档 _dmode_eff(1017:default_mode 可为「自动 · 按型」,先经
      _resolve_auto_mode 按装配宿主「型选择」面板解析)支路在链(其余两档
      零入集)/viggle(LoRA+KSampler 在链)/Turbo(官方臂
      7028-7031 在链,edit 形含 7032/7033);
      正源分线件(te1_asg=装配子图内单参考编码)i2i/edit 加速档(viggle/Turbo)
      在链、直出档懒旁路(0928 黑图修复铁则,与「默认」解绑——1002 R2)。"""
    sg = _xsg(graph)
    assert sg["id"] == xsg_uuid, \
        f"{name}: 加速子图 uuid 应={xsg_uuid!r}(生成器 ACCEL_SG_UUID 固定值),得 {sg['id']!r}"
    assert sg["name"] == ACCEL_SG_NAME, \
        f"{name}: 加速子图 name 应={ACCEL_SG_NAME!r},得 {sg['name']!r}"
    host = _host_of(graph, sg)
    nodes, links = _nodes(graph), _links(graph)
    i_nodes, i_links = _sg_nodes(sg), _sg_links(sg)
    # 宿主(D3:id 沿用原选择件;title 命名铁表)
    assert host["id"] == host_id, \
        f"{name}: 加速宿主 id 应沿用原选择件 id=[{host_id}](D3 id 锚变动最小),得 [{host['id']}]"
    assert host["type"] == xsg_uuid and host["properties"]["subgraph"] == xsg_uuid, \
        f"{name}: [{host_id}] 宿主 type/properties.subgraph 应=加速子图 uuid"
    assert host.get("title") == "[7] 加速子图", \
        f"{name}: [{host_id}] 宿主 title 应=「[7] 加速子图」(1002 ⑤⑧ 带号;与「[6] 文本提示词类型优化子图」成对)," \
        f"得 {host.get('title')!r}"
    assert [o["name"] for o in host["outputs"]] == [o["name"] for o in sg["outputs"]], \
        f"{name}: [{host_id}] 宿主 outputs 应与子图 outputs 同序对齐"
    # 边界槽序逐字锁(D4)
    assert [(i["name"], i["type"]) for i in sg["inputs"]] == boundary_inputs, \
        f"{name}: 加速子图 -10 槽序应={boundary_inputs},得 {[(i['name'], i['type']) for i in sg['inputs']]}"
    got_host = [(i["name"], i.get("link") is not None, "widget" in i) for i in host["inputs"]]
    # 1015 新前端序列化(i2i 先行):widget 型宿主槽剥离 inputs[](面板值存宿主
    # widgets_values,_panel_value 按名冒泡不受影响)——断言收窄为「已接线槽」
    # 逐项对齐;widget 位仅旧格式件(t2i/edit)在册
    got_linked = [t for t in got_host if t[1]]
    want_linked = [t for t in host_inputs if t[1]]
    assert got_linked == want_linked, \
        f"{name}: [{host_id}] 宿主已接线输入应={want_linked},得 {got_linked}"
    for io in sg["inputs"]:      # 契约铁律:widget 型槽 linkIds 同样逐项登记
        assert io.get("linkIds"), \
            f"{name}: 加速子图 inputs[{io['name']}] linkIds 为空(子图工程契约铁律)"
    for io in sg["outputs"]:
        assert io.get("linkIds"), \
            f"{name}: 加速子图 outputs[{io['name']}] linkIds 为空(子图工程契约铁律)"
    # 面板双控件(D5 推荐案:速度档位+seed;值双写,宿主=权威值源)
    b_idx = {n: i for i, (n, _t) in enumerate(boundary_inputs)}
    # 1018inkling:风格件在册时四臂「边界 base」=风格件出口;否则边界直连
    _base_src = (style_lora, 0) if style_lora is not None else (-10, b_idx["model"])
    _panel_expect = [default_mode, 0] + list(panel_extra)
    assert host["widgets_values"] == _panel_expect, \
        f"{name}: [{host_id}] 面板 widgets_values 应={_panel_expect!r},得 {host['widgets_values']}"
    assert sg["widgets"] == host["widgets_values"], \
        f"{name}: 加速子图 widgets[] 应与宿主 widgets_values 双写同值,得 {sg.get('widgets')}"
    _panel_named = {"速度档位": default_mode, "seed": 0}
    if panel_extra:
        _panel_named["σ表"] = panel_extra[0]
    assert host.get("widgets_values_named") == _panel_named, \
        f"{name}: [{host_id}] widgets_values_named 应具名镜像面板控件,得 {host.get('widgets_values_named')}"
    # 机构 census(id 与生成器同表;件数随形——1016turbo 后 turbo 链并入 census:
    # t2i 20/i2i 18/edit 11;1004 qi21 +[7016] 负向生效档位 Note 仍经 note_id 传入即入册)
    want_census = {sel_id: SPEED_SELECT_CLASS, ks_direct: "KSampler",
                   ks_viggle: viggle_class, lora_id: lora_class,
                   seed_id: "PrimitiveInt"}
    if note_id is not None:
        want_census[note_id] = "Note"
    if direct_lora is not None:
        # 1009 用户令:qi21 直出支路挂 Fix v2.0 官方域件(LoraLoaderModelOnly×1.0)
        want_census[direct_lora] = "LoraLoaderModelOnly"
    if vig_fix_lora is not None:
        # 1009 用户令:qi21 viggle 段A 实验臂(Fix v2.0 ×0.5 并权重→ViggleTurboLora 骑上层)
        want_census[vig_fix_lora] = "LoraLoaderModelOnly"
    if style_lora is not None:
        want_census[style_lora] = "LoraLoaderModelOnly"
    if viggle_chain:
        want_census.update({viggle_chain["noise"]: "RandomNoise",
                            viggle_chain["select"]: "KSamplerSelect",
                            viggle_chain["guider"]: "BasicGuider",
                            viggle_chain["sigmas"]: "ViggleTurboSigmas",
                            # 1008 9步满血双段:切分/底模引导/零噪声/段B采样/段B euler
                            viggle_chain["split"]: "SplitSigmas",
                            viggle_chain["guider_base"]: "BasicGuider",
                            viggle_chain["noise_off"]: "DisableNoise",
                            viggle_chain["sampler_b"]: "SamplerCustomAdvanced"})
    # 1016turbo 官方臂 census(LoRA/Guider/Sigmas/SamplerCustom 四共件+edit 专属
    # 噪声/采样器两件——t2i/i2i 复用 viggle 臂 7017/7018 已入册不重复)
    want_census.update({turbo_chain["lora"]: "LoraLoaderModelOnly",
                        turbo_chain["guider"]: "BasicGuider",
                        turbo_chain["sigmas"]: "ManualSigmas",
                        turbo_chain["sampler"]: "SamplerCustomAdvanced"})
    _e_ks_form = e_chain is not None and "sigmas" not in e_chain
    # 1101 Phase1 案B:E 尾 SCA 三件→KSampler 四合一(t2i 首发三件形=无 sigmas/
    # guider 键;i2i/edit Phase 2 前仍五件 SCA 形键全)——e_chain 按键自适应,件数随形
    if e_chain is not None:  # 1023 E混动臂(LoRA/噪声/采样器复用既有件不重复入册)
        want_census.update({e_chain["fix"]: "LoraLoaderModelOnly",
                            e_chain["lazy"]: "LazyCache",
                            e_chain["sampler"]: "KSampler" if _e_ks_form
                            else "SamplerCustomAdvanced"})
        if not _e_ks_form:
            want_census.update({e_chain["sigmas"]: "BasicScheduler",
                                e_chain["guider"]: "BasicGuider"})
    if e_neg_encode is not None:
        # 1218:E臂负向改真编码——此前 [7045].negative 吃边界槽(宿主喂 MyQi21FastEncode
        # 负面出口=正向直通),cfg4 正负同条=空转;现接官方编码件 [7050]
        want_census[e_neg_encode] = "TextEncodeQwenImage21"
    if turbo_chain["noise"] not in want_census:
        want_census[turbo_chain["noise"]] = "RandomNoise"
    if turbo_chain["select"] not in want_census:
        want_census[turbo_chain["select"]] = "KSamplerSelect"
    want_census[7100] = "LoraLoaderModelOnly"  # 1106 HQ 主干件
    if pruna_chain:  # 1108 ⑦PrunaAI 臂(噪声/欧拉复用 7017/7018 不重复入册)
        want_census.update({pruna_chain["lora"]: "ViggleTurboLora",
                            pruna_chain["guider"]: "BasicGuider",
                            pruna_chain["sigmas"]: "ViggleTurboSigmas",
                            pruna_chain["sampler"]: "SamplerCustomAdvanced"})
    got_census = {n["id"]: n["type"] for n in sg["nodes"]}
    assert got_census == want_census, \
        f"{name}: 加速子图应恰 {len(want_census)} 件={want_census},得 {got_census}"
    # 选择件(单点;mode=面板外露,不锁死;wv=宿主默认档镜像,双写同值)
    sel = i_nodes[sel_id]
    assert sel["widgets_values"] == [default_mode], \
        f"{name}: [{sel_id}] 选择件默认档应={default_mode!r}(与宿主双写同值;1002 R2 起分域," \
        f"t2i/i2i=combo 首项 DEFAULT_MODE/edit=EDIT_DEFAULT_MODE 分域档),得 {sel.get('widgets_values')}"
    m_inp = next(i for i in sel["inputs"] if i.get("name") == "mode")
    m_l = i_links[m_inp["link"]]
    assert "widget" in m_inp and (m_l["origin_id"], m_l["origin_slot"]) == (-10, b_idx["速度档位"]), \
        f"{name}: [{sel_id}].mode 应 widget 转输入接 -10 速度档位槽(宿主面板「速度档位」)"
    slot_src = {i["name"]: i_links[i["link"]]["origin_id"]
                for i in sel["inputs"] if i.get("name", "").startswith("latent_")}
    _vig_out = viggle_chain["sampler_b"] if viggle_chain else ks_viggle  # 1008 9步:段B输出
    _want_slot_src = {"latent_turbo": turbo_chain["sampler"], "latent_viggle": _vig_out,
                      "latent_direct": ks_direct}
    if e_chain is not None:  # 1023:E混动档第4槽(追加在末,存量槽序零漂移)
        _want_slot_src["latent_e"] = e_chain["sampler"]
    if pruna_chain:  # 1108:⑦PrunaAI 档第5槽(同末尾追加纪律)
        _want_slot_src["latent_p"] = pruna_chain["sampler"]
    assert slot_src == _want_slot_src, \
        f"{name}: [{sel_id}] latent 槽接线应 {_want_slot_src}(按名寻址,槽序随件),得 {slot_src}"
    assert sel["outputs"][0]["links"] and \
        all(i_links[l]["target_id"] == -20 for l in sel["outputs"][0]["links"]), \
        f"{name}: [{sel_id}] 输出应只汇 -20 LATENT(三支路汇流单点)"
    # Turbo 臂(1016turbo 官方换臂:LoRA=底模唯一挂件,直连边界 model 槽=不与
    # viggle/Fix 同挂;BasicGuider cfg1 纯正向无负口(CFGGuider+空负数学等价);
    # σ=官方 model_index sample_sigmas 逐字(9元素含终止0=8步);正源按形接
    # pos_accel 槽=少步蒸馏单参考沿 0928 域,实弹另证)
    _t_lora = i_nodes[turbo_chain["lora"]]
    assert _t_lora["widgets_values"] == [TURBO_LORA_FILE, 1.0], \
        f"{name}: [{turbo_chain['lora']}] wv 应 [{TURBO_LORA_FILE!r}, 1.0],得 {_t_lora.get('widgets_values')}"
    _tlm = i_links[next(i["link"] for i in _t_lora["inputs"] if i["name"] == "model")]
    assert (_tlm["origin_id"], _tlm["origin_slot"]) == _base_src, \
        f"{name}: Turbo 直连边界 base(1016 令;1018inkling 经风格件 [7034])"
    _t_guid = i_nodes[turbo_chain["guider"]]
    assert not any(i.get("name") == "negative" for i in _t_guid["inputs"]), \
        f"{name}: [{turbo_chain['guider']}] BasicGuider 无负口(cfg1 纯正向)"
    _tg_m = i_links[next(i["link"] for i in _t_guid["inputs"] if i["name"] == "model")]
    assert (_tg_m["origin_id"], _tg_m["origin_slot"]) == (turbo_chain["lora"], 0), \
        f"{name}: [{turbo_chain['guider']}].model 应吃 [{turbo_chain['lora']}] LoRA 出"
    _tg_p = i_links[next(i["link"] for i in _t_guid["inputs"] if i["name"] == "conditioning")]
    assert (_tg_p["origin_id"], _tg_p["origin_slot"]) == (-10, b_idx[pos_accel]), \
        f"{name}: [{turbo_chain['guider']}].conditioning 应接 -10 {pos_accel} 槽(加速支路正源)"
    assert _widget(i_nodes[turbo_chain["sigmas"]], 0) == TURBO_SIGMAS, \
        f"{name}: [{turbo_chain['sigmas']}] σ串应官方 8步表,得 {_widget(i_nodes[turbo_chain['sigmas']], 0)!r}"
    _sca = i_nodes[turbo_chain["sampler"]]
    for slot_name, org in (("noise", turbo_chain["noise"]), ("guider", turbo_chain["guider"]),
                           ("sampler", turbo_chain["select"]), ("sigmas", turbo_chain["sigmas"])):
        l = i_links[next(i["link"] for i in _sca["inputs"] if i["name"] == slot_name)]
        assert (l["origin_id"], l["origin_slot"]) == (org, 0), \
            f"{name}: [{turbo_chain['sampler']}].{slot_name} 应接 [{org}:0],得 ({l['origin_id']},{l['origin_slot']})"
    _sca_lat = i_links[next(i["link"] for i in _sca["inputs"] if i["name"] == "latent_image")]
    assert (_sca_lat["origin_id"], _sca_lat["origin_slot"]) == (-10, b_idx["latent"]), \
        f"{name}: [{turbo_chain['sampler']}].latent_image 应接 -10 latent 槽(边界直连)"
    _tn_in = next((i for i in i_nodes[turbo_chain["noise"]]["inputs"]
                   if i.get("name") == "noise_seed"), None)
    assert _tn_in is not None and "widget" in _tn_in and \
        i_links[_tn_in["link"]]["origin_id"] == seed_id, \
        f"{name}: [{turbo_chain['noise']}].noise_seed 应 widget 转输入接 [{seed_id}] 单源"
    if e_chain is not None:
        # 1023 E混动臂:LazyCache 步跳缓存挂 Fix 尾(缓存补丁在 LoRA 后,缺省参
        # 0.2/15-95%/verbose 关=生产静默档);1101晚 撤 turbo:Fix 直吃 mikkoani 出
        # (t2i=共享 7026/i2i·edit=自有 7044);实弹锚=341→142s(2.41×)
        _e_fix = i_nodes[e_chain["fix"]]
        assert _e_fix["widgets_values"][0] == FIX_LORA_FILE and _e_fix.get("mode",0)==4, \
            f"{name}: [{e_chain['fix']}] E臂Fix 应旁路(mode=4),得 wv={_e_fix.get('widgets_values')} mode={_e_fix.get('mode')}"
        _efm = i_links[next(i["link"] for i in _e_fix["inputs"] if i["name"] == "model")]
        assert (_efm["origin_id"], _efm["origin_slot"]) == (MIKKOANI_LORA_ID, 0)
        _e_lazy = i_nodes[e_chain["lazy"]]
        assert _e_lazy["widgets_values"] == [0.2, 0.15, 0.95, False]
        _elm = i_links[next(i["link"] for i in _e_lazy["inputs"] if i["name"] == "model")]
        assert (_elm["origin_id"], _elm["origin_slot"]) == (e_chain["fix"], 0), \
            f"{name}: [{e_chain['lazy']}] 应挂 fix 尾(fix mode=4 旁路,画布拓扑不改)"
        if _e_ks_form:
            # 1101 Phase1 案B:E 尾=单 KSampler cfg4(四合一)——正向/latent 走边界
            # 槽,负向 1218 起吃 E 臂自有真编码件(e_neg_encode;未传的域仍走边界
            # negative 槽);seed=[7014] 单源直连新扇出
            _e_ks = i_nodes[e_chain["sampler"]]
            _ek_in = {i["name"]: i for i in _e_ks["inputs"]}
            _ek_wv = _e_ks["widgets_values"]
            assert _ek_wv[K_SAMPLER_WV["steps"]] == 40 \
                and _ek_wv[K_SAMPLER_WV["cfg"]] == 4.0 \
                and _ek_wv[K_SAMPLER_WV["sampler"]] == "euler" \
                and _ek_wv[K_SAMPLER_WV["scheduler"]] == "simple" \
                and _ek_wv[K_SAMPLER_WV["denoise"]] in (1, 1.0), \
                f"{name}: [{e_chain['sampler']}] 应 40步/cfg4/euler/simple/denoise1(1101 案B),得 {_ek_wv}"
            _e_neg_src = (-10, b_idx["negative"]) if e_neg_encode is None else (e_neg_encode, 0)
            for slot_name, want in (("model", (e_chain["lazy"], 0)),
                                    ("positive", (-10, b_idx[pos_accel])),
                                    ("negative", _e_neg_src),
                                    ("latent_image", (-10, b_idx["latent"]))):
                _l = i_links[_ek_in[slot_name]["link"]]
                assert (_l["origin_id"], _l["origin_slot"]) == want, \
                    f"{name}: [{e_chain['sampler']}].{slot_name} 上游应 {want},得 ({_l['origin_id']},{_l['origin_slot']})"
            _ek_seed = _ek_in["seed"]
            assert "widget" in _ek_seed and i_links[_ek_seed["link"]]["origin_id"] == seed_id, \
                f"{name}: [{e_chain['sampler']}].seed 应 widget 转输入接 [{seed_id}] 单源(1101 新增扇出)"
            if e_neg_encode is not None:
                # 1218:E臂真负向编码件=官方 TextEncodeQwenImage21,吃宿主引入的「负面文本」
                # (装配层负面词,STRING)与 clip;自带 negative_prompt 空、resolution 0;
                # 输出只喂 [7045].negative。边界 negative 槽自此只喂原生档(ks_direct,
                # cfg1 负向不参与采样)——其余档位连线不变
                _en = i_nodes[e_neg_encode]
                _en_in = {i["name"]: i for i in _en["inputs"]}
                assert _en.get("mode", 0) == 0 and _en["widgets_values"] == ["", "", 0], \
                    f"{name}: [{e_neg_encode}] 应激活态且 wv=['', '', 0](negative_prompt 空/resolution 0)," \
                    f"得 mode={_en.get('mode')} wv={_en.get('widgets_values')}"
                assert "widget" not in _en_in["clip"], \
                    f"{name}: [{e_neg_encode}].clip 应为纯插槽(非 widget 转输入)"
                assert "widget" in _en_in["prompt"], \
                    f"{name}: [{e_neg_encode}].prompt 应 widget 转输入(吃宿主负面词文本)"
                for slot_name, want in (("clip", (-10, b_idx["clip"])),
                                        ("prompt", (-10, b_idx["负面文本"]))):
                    _l = i_links[_en_in[slot_name]["link"]]
                    assert (_l["origin_id"], _l["origin_slot"]) == want, \
                        f"{name}: [{e_neg_encode}].{slot_name} 应接边界 {want},得 ({_l['origin_id']},{_l['origin_slot']})"
                for slot_name in ("negative_prompt", "resolution"):
                    assert _en_in[slot_name].get("link") is None, \
                        f"{name}: [{e_neg_encode}].{slot_name} 不得被连线驱动(空负向的负向/分辨率 0)"
                _en_fans = _en["outputs"][0]["links"] or []
                assert len(_en_fans) == 1, f"{name}: [{e_neg_encode}] 输出应扇出恰一线,得 {_en_fans}"
                _ef = i_links[_en_fans[0]]
                assert (_ef["target_id"], _input_name(i_nodes[_ef["target_id"]], _ef["target_slot"])) \
                    == (e_chain["sampler"], "negative"), \
                    f"{name}: [{e_neg_encode}] 输出应只喂 [{e_chain['sampler']}].negative,得 {_ef}"
                _neg_consumers = {i_links[l]["target_id"] for l in sg["inputs"][b_idx["negative"]]["linkIds"]}
                assert _neg_consumers == {ks_direct}, \
                    f"{name}: 边界 negative 槽应只喂原生档 [{ks_direct}](1218 起 E 臂改吃真编码),得 {_neg_consumers}"
                for slot_name in ("clip", "负面文本"):
                    _ids = sg["inputs"][b_idx[slot_name]]["linkIds"]
                    assert len(_ids) == 1 and i_links[_ids[0]]["target_id"] == e_neg_encode, \
                        f"{name}: 边界「{slot_name}」槽应只喂 [{e_neg_encode}],得 {_ids}"
                if e_neg_ref_slots:
                    # 1219:i2i 画布自带 [7050] 补参考图镜像——与运行时
                    # qwen21_speed._mirror_reference_inputs 同口径(镜像正向编码件的
                    # images.image_* + vae),否则 ComfyUI 里直接跑 i2i 画布手切档 3 时
                    # cfg4 正负不对称(负向缺参考信号;E 臂视觉实弹未做)
                    _want_names = {"image_1": "images.image_1", "image_2": "images.image_2",
                                   "vae": "vae"}
                    for bname in e_neg_ref_slots:
                        assert bname in b_idx, f"{name}: 加速子图边界缺参考镜像槽「{bname}」"
                        _ids = sg["inputs"][b_idx[bname]]["linkIds"]
                        assert len(_ids) == 1 and i_links[_ids[0]]["target_id"] == e_neg_encode, \
                            f"{name}: 边界「{bname}」槽应只喂 [{e_neg_encode}],得 {_ids}"
                        _bl = i_links[_ids[0]]
                        _in_name = _input_name(_en, _bl["target_slot"])
                        assert _in_name == _want_names[bname] and _en_in[_in_name].get("link") == _ids[0], \
                            f"{name}: 边界「{bname}」槽应接 [{e_neg_encode}].{_want_names[bname]}," \
                            f"得 slot {_bl['target_slot']}→{_in_name} link={_en_in.get(_in_name, {}).get('link')}"
                        assert (_bl["origin_id"], _bl["origin_slot"]) == (-10, b_idx[bname]), \
                            f"{name}: 边界「{bname}」槽内线应起 -10:{b_idx[bname]},得 {_bl}"
                else:
                    assert not any(k.startswith("images.image_") for k in _en_in), \
                        f"{name}: [{e_neg_encode}] 无参考镜像槽域不应挂参考图输入,得 {list(_en_in)}"
                    assert "vae" not in _en_in, \
                        f"{name}: [{e_neg_encode}] 无参考镜像槽域不应挂 vae 输入"
        else:
            # 旧 SCA 五件形(i2i/edit Phase 2 前):BasicScheduler simple 40 步=
            # 长调度;guider cfg1 单正条件(同加速正源槽);SCA 噪声/采样器吃共享件
            _e_sched = i_nodes[e_chain["sigmas"]]
            assert _e_sched["widgets_values"] == ["simple", 40, 1.0], \
                f"{name}: [{e_chain['sigmas']}] BasicScheduler 应 simple/40/1.0,得 {_e_sched.get('widgets_values')}"
            _esm = i_links[next(i["link"] for i in _e_sched["inputs"] if i["name"] == "model")]
            assert (_esm["origin_id"], _esm["origin_slot"]) == (e_chain["fix"], 0), \
                f"{name}: [{e_chain['sigmas']}] model 应同挂 E臂Fix 出(σ按混动模型现算)"
            _e_guid = i_nodes[e_chain["guider"]]
            _egm = i_links[next(i["link"] for i in _e_guid["inputs"] if i["name"] == "model")]
            assert (_egm["origin_id"], _egm["origin_slot"]) == (e_chain["lazy"], 0), \
                f"{name}: [{e_chain['guider']}].model 应吃 [{e_chain['lazy']}] 缓存出"
            assert not any(i.get("name") == "negative" for i in _e_guid["inputs"]), \
                f"{name}: [{e_chain['guider']}] E混动引导无负口(cfg1 纯正向,同 Turbo 域)"
            _egp = i_links[next(i["link"] for i in _e_guid["inputs"] if i["name"] == "conditioning")]
            assert (_egp["origin_id"], _egp["origin_slot"]) == (-10, b_idx[pos_accel]), \
                f"{name}: [{e_chain['guider']}].conditioning 应接 -10 {pos_accel} 槽(同加速正源)"
            _e_sca = i_nodes[e_chain["sampler"]]
            for slot_name, want in (("noise", (turbo_chain["noise"], 0)),
                                    ("guider", (e_chain["guider"], 0)),
                                    ("sampler", (turbo_chain["select"], 0)),
                                    ("sigmas", (e_chain["sigmas"], 0)),
                                    ("latent_image", (-10, b_idx["latent"]))):
                _l = i_links[next(i["link"] for i in _e_sca["inputs"] if i["name"] == slot_name)]
                assert (_l["origin_id"], _l["origin_slot"]) == want, \
                    f"{name}: [{e_chain['sampler']}].{slot_name} 上游应 {want},得 ({_l['origin_id']},{_l['origin_slot']})"
    # 支路采样器×2(steps 面板=生效值;seed 单源;cfg=ks_cfgs 直出/viggle 分档;
    # 1004:qi21 直出支路 cfg4=负向真实生效,viggle 蒸馏件恒 1;i2i/edit 恒 1/1)
    _vig_is_chain = viggle_chain is not None
    # 1009:qi21 直出支路 model 源=[7026] Fix v2.0 挂件(官方域),非边界直连
    _direct_model = _base_src if direct_lora is None else (direct_lora, 0)
    _ks_entries = [
        ((ks_direct, STEPS_DIRECT, _direct_model, pos_direct), ks_cfgs[0])
    ] + (
        [] if _vig_is_chain else
        [((ks_viggle, STEPS_VIGGLE, (lora_id, 0), pos_accel), ks_cfgs[1])])
    for (sid, want_steps, model_want, pos_b), want_cfg in _ks_entries:
        ks = i_nodes[sid]
        wv = ks["widgets_values"]
        assert wv[K_SAMPLER_WV["steps"]] == want_steps, \
            f"{name}: [{sid}] steps 应={want_steps}(面板=生效值,步数回归 widget)"
        assert wv[K_SAMPLER_WV["cfg"]] == want_cfg \
            and wv[K_SAMPLER_WV["sampler"]] == "euler" \
            and wv[K_SAMPLER_WV["scheduler"]] == "simple" \
            and wv[K_SAMPLER_WV["denoise"]] in (1, 1.0), \
            f"{name}: [{sid}] cfg/sampler/scheduler/denoise 应 {want_cfg}/euler/simple/1,得 {wv}"
        steps_inp = next((i for i in ks["inputs"] if i.get("name") == "steps"), None)
        assert steps_inp is None or steps_inp.get("link") is None, \
            f"{name}: [{sid}] steps 不得被连线驱动(零联动零摆设值,面板值即执行值)"
        _ks_seed = next(i for i in ks["inputs"] if i["name"] == "seed")
        assert "widget" in _ks_seed and i_links[_ks_seed["link"]]["origin_id"] == seed_id, \
            f"{name}: [{sid}].seed 应 widget 转输入接 [{seed_id}] 单源"
        _mdl = i_links[next(i["link"] for i in ks["inputs"] if i["name"] == "model")]
        assert (_mdl["origin_id"], _mdl["origin_slot"]) == model_want, \
            f"{name}: [{sid}].model 上游应 {model_want}(直出=边界 base/viggle=LoRA)"
        _pos = i_links[next(i["link"] for i in ks["inputs"] if i["name"] == "positive")]
        assert (_pos["origin_id"], _pos["origin_slot"]) == (-10, b_idx[pos_b]), \
            f"{name}: [{sid}].positive 应接 -10 {pos_b} 槽(0928 正源分线硬约束)"
        _neg = i_links[next(i["link"] for i in ks["inputs"] if i["name"] == "negative")]
        assert (_neg["origin_id"], _neg["origin_slot"]) == (-10, b_idx["negative"]), \
            f"{name}: [{sid}].negative 应接 -10 negative 槽(1004:负向编码 CONDITIONING 真实生效)"
        _lat = i_links[next(i["link"] for i in ks["inputs"] if i["name"] == "latent_image")]
        assert (_lat["origin_id"], _lat["origin_slot"]) == (-10, b_idx["latent"]), \
            f"{name}: [{sid}].latent_image 应接 -10 latent 槽(三支路同源)"
    if _vig_is_chain:
        # 1008 官方链:SamplerCustomAdvanced+BasicGuider(cfg1 单正条件,负向不接)
        # +CustomSigmas 官方6σ 逐字+RandomNoise(seed 单源改喂 noise_seed)
        vc = viggle_chain
        sc = i_nodes[ks_viggle]
        assert sc["type"] == "SamplerCustomAdvanced", f"{name}: [{ks_viggle}] 应官方链采样器"
        _in = {i["name"]: i for i in sc["inputs"]}
        _sig_src = (vc["split"], 0) if "split" in vc else (vc["sigmas"], 0)  # 1008 9步:经切分高段
        for nm, want in (("noise", (vc["noise"], 0)), ("guider", (vc["guider"], 0)),
                         ("sampler", (vc["select"], 0)), ("sigmas", _sig_src),
                         ("latent_image", (-10, b_idx["latent"]))):
            _l = i_links[_in[nm]["link"]]
            assert (_l["origin_id"], _l["origin_slot"]) == want, \
                f"{name}: [{ks_viggle}].{nm} 上游应 {want}(官方链接线)"
        assert not any(i["name"] == "negative" for i in sc["inputs"]), \
            f"{name}: 官方链无负向槽(cfg1=空负向)"
        _gu = i_nodes[vc["guider"]]
        _gl = i_links[next(i["link"] for i in _gu["inputs"] if i["name"] == "model")]
        assert (_gl["origin_id"], _gl["origin_slot"]) == (lora_id, 0), \
            f"{name}: BasicGuider.model 应=LoRA 后"
        _gp = i_links[next(i["link"] for i in _gu["inputs"] if i["name"] == "conditioning")]
        assert (_gp["origin_id"], _gp["origin_slot"]) == (-10, b_idx[pos_accel]), \
            f"{name}: BasicGuider.conditioning 应=加速支路正源槽(cfg1)"
        _sel_n = i_nodes[vc["select"]]
        assert _sel_n["widgets_values"] == ["euler"], f"{name}: 链采样器应 euler"
        _sg_n = i_nodes[vc["sigmas"]]
        # 1008 用户令「必须完整发挥」:σ链件=官方 ViggleTurboSigmas(动态 shift 按
        # 分辨率,latent 口必接;nodes 表已提升面板;插值参数随官方件退役)
        assert _sg_n["type"] == "ViggleTurboSigmas", f"{name}: σ链件应=官方 ViggleTurboSigmas"
        # 1015 新序列化:面板提升后的 widget 物化默认串(被接线压制=运行时死值)——
        # 「已提升面板」真证明=nodes 槽接边界「σ表」(宿主九点表直供);
        # 1109 用户令(qi21):σ表下沉支路固化=widget 九点表+nodes 摘链,亦为合法形
        _sg_nodes_in = next((i for i in _sg_n["inputs"] if i.get("name") == "nodes"), None)
        _promoted = (_sg_nodes_in is not None and _sg_nodes_in.get("link") is not None and
                     i_links[_sg_nodes_in["link"]]["origin_id"] == -10 and
                     sg["inputs"][i_links[_sg_nodes_in["link"]]["origin_slot"]]["name"] == "σ表")
        _sunk = (_sg_n.get("widgets_values") == [QI21_ACCEL_PANEL_DEFAULT[0]]
                 and (_sg_nodes_in is None or _sg_nodes_in.get("link") is None))
        assert _promoted or _sunk, \
            f"{name}: σ表应面板提升(i2i/edit,nodes 接边界)或支路固化九点表(1109 qi21)"
        _sg_in = {i["name"]: i for i in _sg_n["inputs"]}
        assert i_links[_sg_in["latent"]["link"]]["origin_slot"] == b_idx["latent"], \
            f"{name}: 官方件 latent 口应接边界槽(动态 shift 按分辨率)"
        _pv = sg["widgets"]
        if len(_pv) > 2:   # 1109 qi21 σ表下沉后面板双控,i2i/edit 仍三控九点表
            assert _pv[2] == QI21_ACCEL_PANEL_DEFAULT[0], f"{name}: 面板默认=9点官方表(9步满血)"
        # 1008 用户令「要 9 步满血」:双段链——[7021]SplitSigmas(step=7) 切高/低段,
        # 段A [7012] sigmas=高段(7步turbo);段B [7024] 底模(摘LoRA)收尾2步:
        # [7022]BasicGuider(边界 base)+[7023]DisableNoise(续采零噪声)+[7025]euler
        _sp = i_nodes[vc["split"]]
        assert _sp["widgets_values"] == [7], f"{name}: SplitSigmas step 应=7(9步=7+2)"
        _sp_in = {i["name"]: i for i in _sp["inputs"]}
        assert i_links[_sp_in["sigmas"]["link"]]["origin_id"] == vc["sigmas"], \
            f"{name}: 切分件应吃 [7020] 全表"
        _scA_in = {i["name"]: i for i in sc["inputs"]}
        assert i_links[_scA_in["sigmas"]["link"]]["origin_id"] == vc["split"] \
            and i_links[_scA_in["sigmas"]["link"]]["origin_slot"] == 0, \
            f"{name}: 段A sigmas 应=切分高段"
        _sb = i_nodes[vc["sampler_b"]]
        assert _sb["type"] == "SamplerCustomAdvanced", f"{name}: 段B 应=SamplerCustomAdvanced"
        _sb_in = {i["name"]: i for i in _sb["inputs"]}
        assert i_links[_sb_in["sigmas"]["link"]]["origin_id"] == vc["split"] \
            and i_links[_sb_in["sigmas"]["link"]]["origin_slot"] == 1, \
            f"{name}: 段B sigmas 应=切分低段(含终止0)"
        assert i_links[_sb_in["latent_image"]["link"]]["origin_id"] == ks_viggle, \
            f"{name}: 段B latent 应=段A输出(连读)"
        assert i_links[_sb_in["noise"]["link"]]["origin_id"] == vc["noise_off"], \
            f"{name}: 段B 噪声应=DisableNoise(续采不重加噪)"
        assert i_links[_sb_in["guider"]["link"]]["origin_id"] == vc["guider_base"], \
            f"{name}: 段B 引导应=底模 BasicGuider(摘 LoRA)"
        assert i_links[_sb_in["sampler"]["link"]]["origin_id"] == vc["select"], \
            f"{name}: 段B 采样器应=[7018] euler 共享扇出(0929 零真重复)"
        _gb = i_nodes[vc["guider_base"]]
        _gb_in = {i["name"]: i for i in _gb["inputs"]}
        _gbm = i_links[_gb_in["model"]["link"]]
        assert (_gbm["origin_id"], _gbm["origin_slot"]) == _base_src, \
            f"{name}: 段B 底模引导应接边界 base(绝不吃 viggle LoRA;1018inkling 经风格件)"
        assert i_links[_gb_in["conditioning"]["link"]]["origin_slot"] == b_idx[pos_accel], \
            f"{name}: 段B 条件应=加速支路正源"
        _sl_in = {i["name"]: i for i in i_nodes[sel_id]["inputs"]}
        assert i_links[_sl_in["latent_viggle"]["link"]]["origin_id"] == vc["sampler_b"], \
            f"{name}: 档2 汇流源应=段B输出"
        _rn = next(i for i in i_nodes[vc["noise"]]["inputs"] if i["name"] == "noise_seed")
        assert "widget" in _rn and i_links[_rn["link"]]["origin_id"] == seed_id, \
            f"{name}: RandomNoise.noise_seed 应接 [{seed_id}] 单源"
    # LoRA(支路 viggle 专属;名白名单不变)
    lora = i_nodes[lora_id]
    assert _widget(lora, 0) == LORA_FILE, \
        f"{name}: LoRA name 应逐字 {LORA_FILE!r}(白名单不变)"
    assert _widget(lora, 1) == 1.0, \
        f"{name}: LoRA strength 应 1.0(1002 衔接批㉔ 用户令「定在 1.0 否则失去意义」,推翻 0925 探针 0.8)"
    _lm = i_links[next(i["link"] for i in lora["inputs"] if i["name"] == "model")]
    # 1009:viggle 臂可前插 Fix 实验挂件(vig_fix_lora),否则边界 base 直连
    _vig_model_want = (vig_fix_lora, 0) if vig_fix_lora is not None else _base_src
    assert (_lm["origin_id"], _lm["origin_slot"]) == _vig_model_want, \
        f"{name}: [{lora_id}].model 上游应 {_vig_model_want}(base 直连臂/Fix 实验前插)"
    if vig_fix_lora is not None:
        _vf = i_nodes[vig_fix_lora]
        assert _widget(_vf, 0) == FIX_LORA_FILE, \
            f"{name}: [{vig_fix_lora}] 应={FIX_LORA_FILE!r}(1009 viggle 实验臂)"
        assert 0 < _widget(_vf, 1) <= 1.0, \
            f"{name}: [{vig_fix_lora}] 实验强度应 (0,1](0.5 起步,官方 1.0=20步域)"
        _vm = i_links[next(i["link"] for i in _vf["inputs"] if i["name"] == "model")]
        assert (_vm["origin_id"], _vm["origin_slot"]) == _base_src, \
            f"{name}: [{vig_fix_lora}].model 应接边界 base(链头;1018inkling 经风格件)"
        _vf_fans = _vf["outputs"][0]["links"] or []
        assert {i_links[link_id]['target_id'] for link_id in _vf_fans} == {lora_id, turbo_chain['lora']}, \
            f"{name}: Fix×0.5 必须保留 viggle 扇出并同时接官方 Turbo"
    lora_fans = sorted(lora["outputs"][0]["links"] or [])
    _lora_feed = viggle_chain["guider"] if viggle_chain else ks_viggle
    assert len(lora_fans) == 1 and i_links[lora_fans[0]]["target_id"] == _lora_feed, \
        f"{name}: [{lora_id}] 输出应扇出恰一线只喂 [{ks_viggle}](支路专属,单源不复用消歧)"
    # 1018inkling 用户令:入口水墨风格 LoRA [7034]×0.3——链头=边界 model 槽唯一
    # 消费者,扇出恰四线(Turbo/viggle或Fix/段B底模/原生臂);文件逐字+强度钉 0.3
    if style_lora is not None:
        _sl = i_nodes[style_lora]
        assert _sl["type"] == "LoraLoaderModelOnly" and _sl.get("mode", 0) == 0, \
            f"{name}: [{style_lora}] 应为激活态 LoraLoaderModelOnly(1018mikko 用户令「默认打开」;旁路=Ctrl+B 后回翻此锚)"
        assert _sl["widgets_values"] == [STYLE_LORA_FILE, STYLE_LORA_STRENGTH], \
            f"{name}: [{style_lora}] wv 应 [{STYLE_LORA_FILE!r}, {STYLE_LORA_STRENGTH}],得 {_sl.get('widgets_values')}"
        _slm = i_links[next(i["link"] for i in _sl["inputs"] if i["name"] == "model")]
        assert (_slm["origin_id"], _slm["origin_slot"]) == (7100, 0), \
            f"{name}: [{style_lora}].model 应接 [7100]HQ 出(1106 主干)"
        _bml = sg["inputs"][b_idx["model"]]["linkIds"]
        assert len(_bml) == 1 and i_links[_bml[0]]["target_id"] == 7100, \
            f"{name}: 边界 model 槽应唯一喂 [7100],得 {_bml}"
        _sl_fans = [i_links[l]["target_id"] for l in (_sl["outputs"][0]["links"] or [])]
        _want_fans = {turbo_chain["lora"],
                      vig_fix_lora if vig_fix_lora is not None else lora_id,
                      direct_lora if direct_lora is not None else ks_direct}
        if viggle_chain:
            _want_fans.add(viggle_chain["guider_base"])
        if e_chain is not None:  # 1101晚 E 撤 turbo:E 的 fix 改吃 style lora 出(t2i=共享7026 已在册/i2i=自有7044)
            _want_fans.add(e_chain["fix"])
        if pruna_chain:  # 1108 ⑦臂:Pruna LoRA 改吃 7034 出(产线标准风格栈)
            _want_fans.add(pruna_chain["lora"])
        assert len(_sl_fans) == len(_want_fans) and set(_sl_fans) == _want_fans, \
            f"{name}: [{style_lora}] 扇出应恰 {sorted(_want_fans)},得 {sorted(_sl_fans)}"
    # seed 单源三用(value=面板「seed」外露;扇出恰三线)
    seed = i_nodes[seed_id]
    assert seed["widgets_values"][:2] == [0, "fixed"], \
        f"{name}: [{seed_id}] seed 单源应默认 0 fixed(三支路共享可复现),得 {seed['widgets_values']}"
    _sv = next(i for i in seed["inputs"] if i["name"] == "value")
    assert "widget" in _sv and \
        (i_links[_sv["link"]]["origin_id"], i_links[_sv["link"]]["origin_slot"]) \
        == (-10, b_idx["seed"]), \
        f"{name}: [{seed_id}].value 应 widget 转输入接 -10 seed 槽(宿主面板「seed」D5 推荐案)"
    seed_targets = sorted((i_links[l]["target_id"],
                           _input_name(i_nodes[i_links[l]["target_id"]], i_links[l]["target_slot"]))
                          for l in seed["outputs"][0]["links"])
    _seed_pairs = [(ks_direct, "seed")]
    if viggle_chain:
        _seed_pairs.append((viggle_chain["noise"], "noise_seed"))
    else:
        _seed_pairs.append((ks_viggle, "seed"))
    _vig_noise_id = (viggle_chain or {}).get("noise")
    if turbo_chain["noise"] != _vig_noise_id:
        _seed_pairs.append((turbo_chain["noise"], "noise_seed"))
    if _e_ks_form:  # 1101 Phase1:E KSampler seed 直连单源(新增扇出;旧 SCA 形无)
        _seed_pairs.append((e_chain["sampler"], "seed"))
    want_targets = sorted(_seed_pairs)
    assert seed_targets == want_targets, \
        f"{name}: [{seed_id}] seed 应单源扇出到各在役支路采样器 seed/noise_seed 槽" \
        f"(R5 单源;t2i/i2i 两线共享噪声件/edit 三线),得 {seed_targets}"
    # 主图拆净(支路机构全在子图;旧注入式件不回潮)
    for banned in banned_main_types:
        hit = [n["id"] for n in graph["nodes"] if n["type"] == banned]
        assert not hit, f"{name}: 主图应零 {banned}(0929 S3:支路机构收进加速子图),得 {hit}"
    for gone in gone_main_ids:
        assert gone not in nodes, \
            f"{name}: 旧注入式件 [{gone}] 应已拆除(不在主图)"
    # 零真重复(0929 复用铁则,三域分域)
    _assert_no_true_duplicates(graph, name)
    # 懒执行三档干跑(作用域遍历;1002 R2 起默认态=default_mode:三档支路成员
    # 表驱动——t2i/i2i 默认态=「自动 · 按型」(1017 增档令,经 _resolve_auto_mode
    # 按装配宿主「型选择」面板解析;1008/1009 viggle→1016turbo 两笔旧口径随令
    # 翻篇)/edit=档3混动(1101 翻默认,E 臂五件入链)。1016turbo 精确表:
    # 共享件 7017/7018(t2i/i2i 噪声/采样器)永不入 viggle 档 not-reach 面
    # (viggle 执行链必含它们喂段A)——只入 _mode_members(双档成员)与 turbo
    # reached 面;edit 的 7032/7033 为 turbo 专属(viggle 塌缩形无共享件),
    # 入各 not-reach 面)
    _turbo_members = tuple(turbo_chain[k] for k in ("lora", "guider", "sigmas", "sampler"))
    _vig_noise_sel = ((viggle_chain or {}).get("noise"), (viggle_chain or {}).get("select"))
    _shared = tuple(dict.fromkeys(x for x in (turbo_chain.get("noise"), turbo_chain.get("select"))
                                  if x is not None and x in _vig_noise_sel))
    _turbo_only = tuple(member for member in _turbo_members if member != vig_fix_lora) + tuple(
        x for x in (turbo_chain.get("noise"), turbo_chain.get("select"))
        if x is not None and x not in _shared)
    _mode_members = {MODE_TURBO: _turbo_members + _shared,
                     MODE_VIGGLE: (lora_id, ks_viggle) + ((vig_fix_lora,) if vig_fix_lora is not None else ()) + _shared,
                     MODE_DIRECT: (ks_direct,)}
    _e_only: tuple = ()
    if e_chain is not None:  # 1023 E混动档成员;1101 Phase1 KSampler 形不吃共享噪声/采样器
        if _e_ks_form:  # t2i 三件形:fix+缓存+KSampler(seed 直连 7014,7017/7018 出 E 链)
            # 1218:真负向编码件(t2i/i2i)随 E 档入成员、其余档一律不执行
            _e_only = (e_chain["lazy"], e_chain["sampler"]) + \
                ((e_neg_encode,) if e_neg_encode is not None else ())
            _mode_members[MODE_E] = ((e_chain["fix"],) + _e_only)
        else:  # i2i/edit Phase 2 前 SCA 五件形(仍吃共享噪声/采样器)
            _e_only = tuple(e_chain[k] for k in ("lazy", "sigmas", "guider", "sampler"))
            _mode_members[MODE_E] = ((e_chain["fix"],) + _e_only + _shared)
    if pruna_chain:  # 1108 ⑦PrunaAI 档成员(吃共享噪声/欧拉=7017/7018 在 _shared)
        _mode_members[MODE_P] = tuple(dict.fromkeys(
            (pruna_chain["lora"], pruna_chain["guider"],
             pruna_chain["sigmas"], pruna_chain["sampler"]) + _shared))
    _all_accel = tuple(dict.fromkeys(_mode_members[MODE_TURBO]
                                     + _mode_members[MODE_VIGGLE] + (ks_direct,)
                                     + _mode_members.get(MODE_E, ())
                                     + _mode_members.get(MODE_P, ())))
    # 1017:默认档可为「自动 · 按型」——先按装配宿主「型选择」面板现值解析成
    # 具体档(型名∈{设定卡,美宣,概念气氛图}→直出,其余含空→Turbo),成员表与默认干跑
    # 都按生效档走(三档 override 干跑不动,仍直查 _mode_members)
    _dmode_eff = _resolve_auto_mode(graph, default_mode)
    dfun = _reach_state(graph, save_id, mode_override=_dmode_eff)
    for nid in _mode_members[_dmode_eff]:
        assert _reach_has(dfun, xsg_uuid, nid), \
            f"{name}: 默认态({default_mode}→生效档{_dmode_eff})支路成员 [{nid}] 应在执行链(宿主默认档)"
    for nid in _all_accel:
        if nid not in _mode_members[_dmode_eff]:
            assert not _reach_has(dfun, xsg_uuid, nid), \
                f"{name}: 默认态({default_mode}→生效档{_dmode_eff})未选支路 [{nid}] 不应执行(懒选择零加载)"
    for sk, nid in ((xsg_uuid, sel_id), (xsg_uuid, seed_id),
                    (None, host_id), (None, latent_src_id), (None, model_src_id)):
        assert _reach_has(dfun, sk, nid), \
            f"{name}: 默认态共享成员 ({sk and '加速子图' or '主图'}, {nid}) 应在执行源内"
    dvig = _reach_state(graph, save_id, mode_override=MODE_VIGGLE)
    assert _reach_has(dvig, xsg_uuid, lora_id) and _reach_has(dvig, xsg_uuid, ks_viggle), \
        f"{name}: 档1(viggle)执行图应含 LoRA+KSampler[{ks_viggle}]"
    for nid in (ks_direct,) + _turbo_only + _e_only:
        assert not _reach_has(dvig, xsg_uuid, nid), \
            f"{name}: 档1 [{nid}] 不应执行(懒选择只拉起 viggle 支路)"
    ddir = _reach_state(graph, save_id, mode_override=MODE_DIRECT)
    assert _reach_has(ddir, xsg_uuid, ks_direct), \
        f"{name}: 档0(直出)KSampler 应在执行链(40 步主线)"
    for nid in (lora_id, ks_viggle) + _turbo_only + _shared + _e_only:
        assert not _reach_has(ddir, xsg_uuid, nid), \
            f"{name}: 档0 [{nid}] 不应执行(懒选择零加载)"
    dturbo = _reach_state(graph, save_id, mode_override=MODE_TURBO)
    for nid in _mode_members[MODE_TURBO]:
        assert _reach_has(dturbo, xsg_uuid, nid), \
            f"{name}: 档0(Turbo)官方臂成员 [{nid}] 应在执行链(主加速支路)"
    for nid in (ks_direct, lora_id, ks_viggle) + _e_only:
        assert not _reach_has(dturbo, xsg_uuid, nid), \
            f"{name}: 档0(Turbo) [{nid}] 不应执行(懒选择只拉起 Turbo 支路)"
    if e_chain is not None:  # 1023 档3(E混动)干跑:混动成员在链,其余支路懒旁路
        de = _reach_state(graph, save_id, mode_override=MODE_E)
        for nid in _mode_members[MODE_E]:
            assert _reach_has(de, xsg_uuid, nid), \
                f"{name}: 档3(E混动)支路成员 [{nid}] 应在执行链(缓存+混动四件)"
        for nid in ((ks_direct, lora_id, ks_viggle)
                    + tuple(turbo_chain[k] for k in ("guider", "sigmas", "sampler"))):
            assert not _reach_has(de, xsg_uuid, nid), \
                f"{name}: 档3(E混动) [{nid}] 不应执行(懒选择只拉起混动支路;turbo LoRA 共享除外)"
    # 0928 黑图修复干跑(i2i/edit 单参考编码在装配子图):加速档(viggle/Turbo)
    # 在链/直出档懒旁路(1002 R2 起与「默认」解绑——正源随档位,不随默认)
    if te1_asg is not None:
        asg_uuid = _asg(graph)["id"]
        # 1101 edit 入列 E混动(=首个 e_chain×te1_asg 同传域):E 档=加速域档,
        # 正源同走单参考编码(0928 域,同 Turbo;asg_uuid 上提防 1620 段先用后赋)
        if e_chain is not None:
            assert _reach_has(de, asg_uuid, te1_asg), \
                f"{name}: 档3(E混动)正源应单参考编码 [{te1_asg}](positive_single 域,同 Turbo)"
        # 1014 i2i 翻案:viggle 正源回切主编码(多参考)后,viggle 档断言对象切换;
        # Turbo 仍单参考编码(0928 域保守沿用,实弹另证)
        if vig_pos_asg is not None:
            assert _reach_has(dvig, asg_uuid, vig_pos_asg), \
                f"{name}: viggle 档正源应主编码 [{vig_pos_asg}](1014 回切:σ表+9步双段挂正)"
            assert not _reach_has(dvig, asg_uuid, te1_asg), \
                f"{name}: viggle 档单参考编码 [{te1_asg}] 不应在链(Turbo 专属)"
        else:
            assert _reach_has(dvig, asg_uuid, te1_asg), \
                f"{name}: 加速档正源应单参考编码 [{te1_asg}](0928 修复:双参考崩少步蒸馏)"
        assert _reach_has(dturbo, asg_uuid, te1_asg), \
            f"{name}: Turbo 档正源应单参考编码 [{te1_asg}](1016turbo 沿 0928 域)"
        assert not _reach_has(ddir, asg_uuid, te1_asg), \
            f"{name}: 直出档正源应回双参考(懒旁路)[{te1_asg}]"


def _input_name(node: dict, slot: int) -> str:
    return node["inputs"][slot].get("name", "")


# (_slot_origin/_assert_seed_input_wired 随 0929 S3 收装退役:加速域 seed/正源
#  溯源改边界槽断言入 _assert_accel_subgraph,主图扁平溯源器无调用点删除)


def _resolve_default_string_origins(graph: dict) -> dict:
    """沿主编码 prompt 上游开关的 false 支路走到底 = 直写选配臂的最终来源集合。

    (0926 裁定1 PE 开路含画布本体:qi21/edit/i2i 的 PE 开关默认 true,默认文本=
    PE 改写器运行时输出、静态不可逐字;本走臂=on_false 直写选配档的来源核验。)
    0929 S3 作用域版:主编码可在装配子图内(edit [6];以「喂 positive 输出的
    编码器=主编码」定位,双参考正源口径),-10 边界按名冒泡回主图——t2i 静态件
    零子图走旧路;edit 终点=主图 [22] PrimitiveStringMultiline(原始用户词)。"""
    m_nodes, m_links = _nodes(graph), _links(graph)
    if _sgs(graph):
        asg = _asg(graph)
        sg_nodes, sg_links = _sg_nodes(asg), _sg_links(asg)
        pos_io = next(o for o in asg["outputs"] if o["name"] == "positive")
        te_id = sg_links[pos_io["linkIds"][0]]["origin_id"]
        main_te, scope_key = sg_nodes[te_id], asg["id"]
        assert main_te["type"] in TE_CLASSES  # 1025 并集:edit 手术件=新类,存档件=官方类
    else:
        main_te = next(
            n for n in graph["nodes"]
            if n["type"] in TE_CLASSES  # 1025 并集(官方 t2i 件仍官方类,truthful)
            and any(i["name"] == "prompt" and i.get("link") for i in n["inputs"])
        )
        sg_nodes, sg_links, scope_key = m_nodes, m_links, None
    subs = {sg["id"]: sg for sg in _sgs(graph)}
    stack: list[tuple] = []
    lid = next(i["link"] for i in main_te["inputs"] if i["name"] == "prompt")
    l = sg_links[lid]
    if scope_key is not None and l["origin_id"] == -10:
        host = _host_of(graph, _asg(graph))
        hi = next(i for i in host["inputs"]
                  if i["name"] == _asg(graph)["inputs"][l["origin_slot"]]["name"])
        stack.append((None, m_nodes[m_links[hi["link"]][1]]))
    else:
        stack.append((scope_key, sg_nodes[l["origin_id"] if scope_key is not None
                                           else l[1]]))
    origins: dict[tuple, dict] = {}
    hops = 0
    while stack:
        sc, node = stack.pop()
        if (sc, node["id"]) in origins:
            continue
        origins[(sc, node["id"])] = node
        hops += 1
        assert hops <= 60, "默认链解析超限(疑似环)"
        if node["type"] == "Reroute":
            rl = (sg_links if sc is not None else m_links)[node["inputs"][0]["link"]]
            stack.append((sc, (sg_nodes if sc is not None else m_nodes)[rl["origin_id"]]))
        elif node["type"] == "ComfySwitchNode":
            # 0926 裁定1:PE 开关默认 true=PE 开路;本走臂固定 on_false(直写选配)
            sl = (sg_links if sc is not None else m_links)[node["inputs"][0]["link"]]
            if sc is not None and sl["origin_id"] == -10:
                sg = subs[sc]
                host = _host_of(graph, sg)
                hi = next(i for i in host["inputs"]
                          if i["name"] == sg["inputs"][sl["origin_slot"]]["name"])
                stack.append((None, m_nodes[m_links[hi["link"]][1]]))
            else:
                oid = sl[1] if isinstance(sl, list) else sl["origin_id"]
                stack.append((sc, (sg_nodes if sc is not None else m_nodes)[oid]))
        elif node["type"] in (QI21_SG_SEL_CLASS, I2I_SG_SEL_CLASS, I2I_SG_FINAL_CLASS):
            # 1001 edit 同构收编:直写选配臂=「装配全文」槽(名寻址;pe开=PE出文
            # 运行时文本静态不可逐字,同 ComfySwitchNode 固定走 on_false 口径)
            raw_slot = {I2I_SG_SEL_CLASS: "原始指令", I2I_SG_FINAL_CLASS: "正向提示词"}.get(
                node["type"], "装配全文")
            sl = (sg_links if sc is not None else m_links)[
                next(i["link"] for i in node["inputs"] if i["name"] == raw_slot)]
            if sc is not None and sl["origin_id"] == -10:
                sg = subs[sc]
                host = _host_of(graph, sg)
                hi = next(i for i in host["inputs"]
                          if i["name"] == sg["inputs"][sl["origin_slot"]]["name"])
                if hi.get("link") is not None:
                    stack.append((None, m_nodes[m_links[hi["link"]][1]]))
            else:
                oid = sl[1] if isinstance(sl, list) else sl["origin_id"]
                stack.append((sc, (sg_nodes if sc is not None else m_nodes)[oid]))
        elif node["type"] in ("StringConcatenate", I2I_SG_ASM_CLASS):
            for inp in node["inputs"]:
                if inp.get("link") is None:
                    continue
                il = (sg_links if sc is not None else m_links)[inp["link"]]
                if sc is not None and il["origin_id"] == -10:
                    sg = subs[sc]
                    host = _host_of(graph, sg)
                    hi = next(i for i in host["inputs"]
                              if i["name"] == sg["inputs"][il["origin_slot"]]["name"])
                    if hi.get("link") is not None:
                        stack.append((None, m_nodes[m_links[hi["link"]][1]]))
                else:
                    oid = il[1] if isinstance(il, list) else il["origin_id"]
                    stack.append((sc, (sg_nodes if sc is not None else m_nodes)[oid]))
    return {nid: n for (_sc, nid), n in origins.items()
            if n["type"] in ("StringConstant", "PrimitiveStringMultiline")}


# ── 0. MyQi21SpeedSelect 档位契约互锁(0929 并行化:节点件↔三画布;设计 §4
#      「combo 列表即契约」——/prompt 闭集硬校验,不在列表=HTTP 400)───────────

class TestSpeedSelectContract0929:
    # 0929 S3 收装批迁子图版(Trellis 09-29-qi21-canvas-batch D3/D4/D5;原扁平
    # 选择件断言随收装重写:选择件=加速子图内 [214]/[192]/[59],宿主=原选择件
    # id 原位改造 [208]/[190]/[58])。
    XHOSTS = {"qi21": QI21_XHOST_ID, "i2i": I2I_XHOST_ID, "edit": EDIT_XHOST_ID}
    XSELS = {"qi21": QI21_XSEL_ID, "i2i": I2I_XSEL_ID, "edit": EDIT_XSEL_ID}
    XSG_UUIDS = {"qi21": QI21_XSG_UUID, "i2i": I2I_XSG_UUID, "edit": EDIT_XSG_UUID}

    def test_combo_closed_set_and_default_first(self):
        """1101 默认=档3混动(升首);手动档精确串不变(档号=历史恒定标识,与 combo 序解耦),自动按型居末供显式选择。"""
        assert [m for m, _s in SPEED_MODES] == \
            ["4 · PrunaAI 6步", "3 · 混动 40步+缓存", "0 · Turbo 8步", "1 · 原生出图", "2 · viggle", "自动 · 按型"]
        assert DEFAULT_MODE == SPEED_MODES[0][0] == MODE_P  # 1108 用户令:档4 PrunaAI 升默认
        assert [s for _m, s in SPEED_MODES] == \
            ["latent_p", "latent_e", "latent_turbo", "latent_direct", "latent_viggle", None]

    def test_lazy_protocol_shape(self):
        """懒执行语义位(结构面):三 latent 槽全 optional 全 lazy(执行器对 lazy 槽
        默认不建强依赖)+懒钩子实名 check_lazy_status(本版引擎 execution.py 只认
        此名,照旧资料写 check_lazy_inputs 会静默失效——research/05 §2.1;
        S0 探针 A 级实证子图环境同款生效,research/lazy-in-subgraph.md);
        1017:optional 增「型名」STRING 信号槽=**非 lazy** 普通槽(自动档路由用,
        接 MyQi21DaojieBase「型名」出,未接线/留空=按 Turbo 缺省安全侧)。"""
        it = _speed_mod.MyQi21SpeedSelect.INPUT_TYPES()
        assert it["required"]["mode"][0] == [m for m, _s in SPEED_MODES]
        assert set(it["optional"]) == \
            {"latent_turbo", "latent_viggle", "latent_direct", "型名", "latent_e", "latent_p"}
        for slot_name in ("latent_turbo", "latent_viggle", "latent_direct", "latent_e", "latent_p"):
            slot = it["optional"][slot_name]
            assert slot[0] == "LATENT" and slot[1].get("lazy") is True, \
                f"三 latent 槽应全 lazy(未选支路零执行零加载),得 {slot}"
        _tn = it["optional"]["型名"]
        assert _tn[0] == "STRING" and not _tn[1].get("lazy"), \
            f"「型名」应为非 lazy STRING 信号槽(1017 自动档路由),得 {_tn}"
        assert hasattr(_speed_mod.MyQi21SpeedSelect, "check_lazy_status")

    def test_exactly_two_subgraphs_0929(self):
        """子图计数锚(0929 立两子图;1017up4 超分四法役:t2i/i2i 扩 6 定义
        =装配+加速+A/B/C/D 四宿主串联母线,edit 恒 2 不动)。职责互斥;
        两宿主都在主图(properties.subgraph 挂钩)。id 作用域安全:主图∩各子图
        =∅(执行展开安全;D 子图内 [501][502] 随迁=主图已删同号件,亦 ∅);
        qi21 已知撞号钉死(main∩装配=∅(S8 起)、装配∩加速=∅(S8 起))
        ——已知集之外任何新撞号即红;1017up4 增:主图∩{A,B,C,D} 两两与
        装配/加速 全域 ∅(四法定义跨件复用同构,内部 71xx 段撞号合法不判)。"""
        for name in ("qi21", "i2i", "edit"):
            graph = GRAPHS[name]
            sgs = _sgs(graph)
            # 1022 洗底子图入列:t2i/i2i 均=装配+加速+超分D+洗底④b 四定义(edit 恒2)
            want_n = {"qi21": 4, "i2i": 4}.get(name, 2)
            assert len(sgs) == want_n, \
                f"{name}: 应恰 {want_n} 子图(1018 终版装配+加速+超分D;1022 t2i/i2i 各收洗底④b;1108 二采退役撤收;edit 恒2),得 {len(sgs)}"
            names = sorted(sg["name"] for sg in sgs)
            want_names = sorted([ASSEMBLY_SG_NAME_T2I, ACCEL_SG_NAME]
                                + ([UP4[t]["name"] for t in "D"]
                                   if name in ("qi21", "i2i") else [])
                                + ([T2I_WASH_SG_NAME] if name in ("qi21", "i2i") else []))
            assert names == want_names, \
                f"{name}: 子图 name 集合漂移,得 {names}"
            hosts = [n for n in graph["nodes"]
                     if n.get("properties", {}).get("subgraph") in {sg["id"] for sg in sgs}]
            assert len(hosts) == want_n, \
                f"{name}: 各子图应各恰 1 宿主(properties.subgraph 挂钩),得 {[h['id'] for h in hosts]}"
            # id 作用域(执行展开安全)
            mids = {n["id"] for n in graph["nodes"]}
            sg_ids = {sg["name"]: {n["id"] for n in sg["nodes"]} for sg in sgs}
            assert not (mids & sg_ids[ACCEL_SG_NAME]), \
                f"{name}: 主图∩加速子图 应=∅(执行展开安全),得 {sorted(mids & sg_ids[ACCEL_SG_NAME])}"
            want_ma = set()  # 1001 S8 集成轮:装配子图 W1[208] 随 22 件退役,历史撞号 {208} 消亡
            assert mids & sg_ids[ASSEMBLY_SG_NAME_T2I] == want_ma, \
                f"{name}: 主图∩装配子图 应={sorted(want_ma) or '∅'},得 {sorted(mids & sg_ids[ASSEMBLY_SG_NAME_T2I])}"
            want_ax = set()  # 1001 S8:装配子图 Strip/W1[206][207] 随 22 件退役,历史撞号消亡
            assert sg_ids[ASSEMBLY_SG_NAME_T2I] & sg_ids[ACCEL_SG_NAME] == want_ax, \
                f"{name}: 装配∩加速 应={sorted(want_ax) or '∅'},得 {sorted(sg_ids[ASSEMBLY_SG_NAME_T2I] & sg_ids[ACCEL_SG_NAME])}"
            # 1017up4:四法子图 ∩ 主图 = ∅(收装随迁件同号出清+新宿主不与内部撞号)
            for t in "D":
                if UP4[t]["name"] in sg_ids:
                    assert not (mids & sg_ids[UP4[t]["name"]]), \
                        f"{name}: 主图∩{t}子图 应=∅,得 {sorted(mids & sg_ids[UP4[t]['name']])}"

    def test_accel_host_id_reuse_0929(self):
        """加速宿主 id 沿用(D3:原选择件原位改造,id 锚变动最小——t2i[208]/
        i2i[190]/edit[58]);宿主 type=加速子图 uuid(固定值幂等);title=「加速子图」
        (命名铁表,与「[40] 装配子图」成对);装配宿主三件同 id=[40](edit 承
        t2i 装配段惯例,D9)。id 漂移(重跑回退到摊开形)即红。"""
        for name in ("qi21", "i2i", "edit"):
            graph = GRAPHS[name]
            xsg = _xsg(graph)
            host = _host_of(graph, xsg)
            assert host["id"] == self.XHOSTS[name], \
                f"{name}: 加速宿主 id 应=[{self.XHOSTS[name]}](1002 ⑫ 编号重排),得 [{host['id']}]"
            assert xsg["id"] == self.XSG_UUIDS[name], \
                f"{name}: 加速子图 uuid 应={self.XSG_UUIDS[name]!r}(生成器 ACCEL_SG_UUID),得 {xsg['id']!r}"
            assert host.get("title") == "[7] 加速子图", \
                f"{name}: 加速宿主 title 应=「[7] 加速子图」(1002 ⑤⑧ 带号),得 {host.get('title')!r}"
            ahost = _host_of(graph, _asg(graph))
            assert ahost["id"] == 6, \
                f"{name}: 装配宿主 id 应=[6](1002 ⑫ 三件同段号),得 [{ahost['id']}]"
            assert ahost.get("title") == "[6] 文本提示词类型优化子图", \
                f"{name}: 装配宿主 title 应=「[6] 文本提示词类型优化子图」(1002 ⑬),得 {ahost.get('title')!r}"
            assert _asg(graph)["name"] == ASSEMBLY_SG_NAME_T2I, \
                f"{name}: 装配子图 name 应={ASSEMBLY_SG_NAME_T2I!r},得 {_asg(graph)['name']!r}"

    def test_accel_panel_controls_present_0929(self):
        """宿主面板双控件在位(D5 推荐案落地,回退案未启用):「速度档位」COMBO
        (闭集单源=自研件 SPEED_MODES import 互锁;默认档分域——qi21/i2i=
        「自动 · 按型」(1017 增档令,推翻 1008/1009 viggle 与 1016turbo 提首
        两笔口径)/edit=EDIT_DEFAULT_MODE(1101 翻档3混动;1016turbo 承位与
        旧 1003 翻案 Fun-Acc 均留档))
        +「seed」INT
        (默认 0;子图内 seed 单源 value 经 -10 槽外露);widgets_values 与子图
        widgets[] 双写同值+具名镜像(宿主=权威值源);控件型边界槽在子图 -10 IO
        在册(i2i/edit 宿主输入列全列形态含 widget 位,t2i 仅连线槽形态——
        序列化差异如实记,控件序两形态同源)。"""
        for name in ("qi21", "i2i", "edit"):
            graph = GRAPHS[name]
            xsg = _xsg(graph)
            host = _host_of(graph, xsg)
            dmode = DEFAULT_MODE_OF[name]
            # 1008 用户令:qi21 面板三控(σ表);1014 i2i viggle 官方化随批同款;
            # 1109 用户令:qi21 σ表下沉 viggle 支路 [7020] 固化九点表(面板摘除回双控),i2i/edit 维持
            _sigma_names = ("i2i", "edit")  # 1016edit9:edit 双段换血后 σ表同入面板
            _panel_wv = [dmode, 0] + (QI21_ACCEL_PANEL_DEFAULT if name in _sigma_names else [])
            assert host["widgets_values"] == _panel_wv, \
                f"{name}: [{host['id']}] 面板应={_panel_wv!r},得 {host['widgets_values']}"
            _panel_named = {"速度档位": dmode, "seed": 0}
            if name in _sigma_names:
                _panel_named["σ表"] = QI21_ACCEL_PANEL_DEFAULT[0]
            assert host.get("widgets_values_named") == _panel_named, \
                f"{name}: [{host['id']}] 具名镜像漂移,得 {host.get('widgets_values_named')}"
            assert xsg["widgets"] == host["widgets_values"], \
                f"{name}: 子图 widgets[] 与宿主 widgets_values 应双写同值,得 {xsg.get('widgets')}"
            w_types = {i["name"]: i["type"] for i in xsg["inputs"]}
            assert w_types.get("速度档位") == "COMBO" and w_types.get("seed") == "INT", \
                f"{name}: 加速子图应含控件型边界槽 速度档位(COMBO)/seed(INT),得 {w_types}"
            if name in _sigma_names:
                assert w_types.get("σ表") == "STRING", \
                    f"{name}: 加速子图应含 σ表(STRING) 面板槽(1008 令),得 {w_types}"
                assert "插值" not in w_types, \
                    f"{name}: 「插值」控件应随官方件退役(KJNodes 专用参,1008 令),得 {w_types}"

    def test_assembly_rgba_tri_state_controls_0929(self):
        """透明/三态面板控件(0929 S2 D6 立;1001 用户测试批 ④⑥⑦ qi21 分支重立):
        qi21=「透明」BOOLEAN(Q4 裁定,默认 false;仅自由型显示,值恒存不被改写
        ——九型=按型 rgba_default 自动,[210] 三态件退役,i2i 侧三态锚零动);
        i2i 宿主面板持三态控件默认自动(1001 ① 文案轮);edit 无 MyQi21DaojieBase/无 RGBA 机构=
        不适用(research/s3-edit §3 如实记,面板控件=指令/PE开关 两控)。"""
        graph = GRAPHS["qi21"]
        host = _host_of(graph, _asg(graph))
        # 2005 用户精简面板:手动宽/高已删,透明/PE启用? 仍在 widgets_values
        assert "PE启用?" not in host.get("widgets_values_named", {}), \
            "qi21: PE启用? 应随 1006 四轮退役(AI扩写恒开)"
        for gone in ("RGBA透明", "画幅联动开关"):
            assert gone not in host.get("widgets_values_named", {}), \
                f"qi21: 旧控件「{gone}」应已退役(1001 用户测试批)"
        for name, control in (("i2i", "RGBA透明"),):
            graph = GRAPHS[name]
            host = _host_of(graph, _asg(graph))
            assert _panel_value(graph, _asg(graph), control) == "自动", \
                f"{name}: 装配宿主面板「{control}」应默认=自动(四型开/五型关,手动权威不固化;1001 ① 文案)"
            assert control in host.get("widgets_values_named", {}), \
                f"{name}: 装配宿主 widgets_values_named 应具名镜像「{control}」"
        edit_controls = ASSEMBLY_PANEL_CONTROLS["edit"]
        edit_host = _host_of(GRAPHS["edit"], _asg(GRAPHS["edit"]))
        # 1126 提速手术:PE启用? 随 PE 链退役,edit 面板单控件=指令
        assert edit_host["widgets_values"] == [
            edit_host["widgets_values_named"]["指令"]], \
            "edit 装配宿主面板应=指令 单控(1126 提速手术:PE启用? 随 PE 链退役)"
        assert edit_controls == ["指令"], "edit 面板控件表应恰 指令(1126 提速手术)"

    def test_assembly_preview_text_slot_d10(self):
        """装配子图预览文本槽序(D10,0929 S4 槽位批已落地):预览/过目类文本输出槽
        (qi21=最终文本/i2i=prompt)=最末槽(节点最底)——槽序与下游去向对齐,导线
        不再翻越其余输出走线(qi21:最终文本→[27] 预览随槽迁 [40] 右下袋,主图交叉
        16→13;i2i:prompt→[28] 预览迁宿主右下袋 (5700,1800),主图交叉 14→12;两件
        均网格搜索定值,est/线遮/组框全清);edit 出生即带 D10 序=无预览槽(空真满足,
        [15] 输出即无外部消费者,research/s3-edit §1 记账;若补预览件新槽必须最末)。
        宿主 outputs 与子图 outputs 同序镜像(reach 下钻口径)。"""
        want_seqs = {
            # 1006 四轮:qi21 四出(wh_ratio/PE启用? 随 AI扩写恒开退役;[4018] 恒九型);
            # 1017 型名穿界:两域尾加「型名」STRING 出([4010] 型名出穿 -20 边界)
            "qi21": ["positive", "negative", "width", "height", "型名"],
            "i2i": ["prompt", "画幅W", "画幅H", "negative", "型名", "使用类型画幅"],
            # 1015 编码器出子图役:positive/negative/latent/positive_single 四槽随
            # [4015]/[171] 迁主画布退役——子图收纯「提示词装配」,三出=终稿+画幅
            "edit": ["positive", "negative", "latent", "positive_single"],
        }
        for name in ("qi21", "i2i", "edit"):
            graph = GRAPHS[name]
            asg = _asg(graph)
            got = [o["name"] for o in asg["outputs"]]
            assert got == want_seqs[name], \
                f"{name}: 装配子图输出槽序应={want_seqs[name]},得 {got}"
            host = _host_of(graph, asg)
            assert [o["name"] for o in host["outputs"]] == got, \
                f"{name}: 装配宿主 outputs 应与子图 outputs 同序镜像"
        if D10_PREVIEW_SLOT_LAST:   # S4 槽位批落地后翻 True(此处为翻转点,一次同批)
            for name, slot_name in (("i2i", "prompt"),):
                outs = [o["name"] for o in _asg(GRAPHS[name])["outputs"]]
                # 1015 画幅按型联动:prompt 后追加 画幅W/画幅H 两 INT 槽(非文本槽),
                # D10 语义收窄=「prompt 应=文本类最末槽」(其后仅允非文本槽)
                assert outs.index(slot_name) == 0 and outs[1:3] == ["画幅W", "画幅H"], \
                    f"{name}: prompt/W/H 原槽序必须稳定，负向仅追加第四口，得 {outs}"
                assert outs[3:] == ["negative", "型名", "使用类型画幅"], \
                    f"{name}: 原negative/型名槽保持，第六槽为用途画幅BOOLEAN，得 {outs[3:]}"
        # 1004:qi21「最终文本」槽随编码器迁出退役(预览改吃槽0 positive,断言在
        # test_subgraph_outputs_feed_sampler_latent_and_preview);edit 无预览槽=空真

    def test_three_files_default_mode_consistent(self):
        """三件各自宿主=选择件同值(AC):加速子图内选择件 widgets_values 与宿主
        面板首控(权威值源)同值——默认档分域:qi21/i2i=MODE_AUTO(1017 增档令
        「自动 · 按型」,推翻 1008/1009 viggle 与 1016turbo 提首两笔口径)/
        edit=EDIT_DEFAULT_MODE(1101 翻 MODE_E 档3混动;1016turbo 承位与旧
        1003 翻案 Fun-Acc 均留档);任一件面板漂移即红。"""
        _DMODE_OF = DEFAULT_MODE_OF
        for name in ("qi21", "i2i", "edit"):
            xsg = _xsg(GRAPHS[name])
            sel = _sg_nodes(xsg)[self.XSELS[name]]
            assert sel["type"] == SPEED_SELECT_CLASS, \
                f"{name}: [{self.XSELS[name]}] 应为 {SPEED_SELECT_CLASS}(加速子图内)"
            dmode = _DMODE_OF[name]
            assert sel["widgets_values"] == [dmode], \
                f"{name}: [{self.XSELS[name]}] 默认档应={dmode!r}(与宿主同值)," \
                f"得 {sel.get('widgets_values')}"
            assert _host_of(GRAPHS[name], xsg)["widgets_values"][0] == dmode, \
                f"{name}: 加速宿主面板「速度档位」应={dmode!r}"

    def test_s1_naming_batch_0929(self):
        """0929 S1 命名批铁表逐字锁(D1/D3;S3 后三件齐):[40] 宿主 title 三件
        统一=稳定短名「[40] 装配子图」;子图 name=「[40] 道劫·装配子图(双击进入)」
        (三件同名);三件选择件 title=用户语言短名「出图速度选择」(同构节点跨件
        同名=R6,现居加速子图内)。被删说明由组框标题+用法 Note 承载(信息零丢失)
        ——名字漂移即红。"""
        for name in ("qi21", "i2i", "edit"):
            graph = GRAPHS[name]
            host = _host_of(graph, _asg(graph))
            assert host.get("title") == "[6] 文本提示词类型优化子图", \
                f"{name}: [6] 宿主 title 应=「[6] 文本提示词类型优化子图」(1002 ⑬ 更名),得 {host.get('title')!r}"
            assert _asg(graph)["name"] == ASSEMBLY_SG_NAME_T2I, \
                f"{name}: 子图 name 应={ASSEMBLY_SG_NAME_T2I!r},得 {_asg(graph)['name']!r}"
            sel = _sg_nodes(_xsg(graph))[self.XSELS[name]]
            assert sel.get("title") == "[7015] 出图速度选择·自研", \
                f"{name}: [{self.XSELS[name]}] 选择件 title 应=「[7015] 出图速度选择·自研」(1002 ⑤⑧)," \
                f"得 {sel.get('title')!r}"
            assert _host_of(graph, _xsg(graph)).get("title") == "[7] 加速子图", \
                f"{name}: 加速宿主 title 应=「[7] 加速子图」(1002 ⑤⑧ 带号)"


# ── 0b. 1017 型名信号穿界+「自动 · 按型」默认(正向锚;接线真源六值=
#       TYPE_WIRE_OF_1017,手术脚本 qi21_typespeed_t2i_1017.py /
#       qi21_typespeed_i2i_1017.py 同表;edit 不入 1017 域零涉)───────────────

class TestTypeSignalAuto1017:
    """1017 增档令两域正向锚:型名信号全链=装配宿主「型名」出(根线)→加速
    宿主「型名」入→子图内 -10 边界→[7015] 槽4(自动档路由信号,断线/空=按
    Turbo 缺省安全侧);装配侧 [4010] 第六出单扇出穿 -20 边界;四面 widget
    默认=「自动 · 按型」;Note 402 新档 token 在场(t2i 双字段同文/i2i 长文
    wvn.text)。"""

    DOMAINS = ("qi21", "i2i")
    HOSTS = {"qi21": QI21_HOST_ID, "i2i": I2I_HOST_ID}
    XHOSTS = {"qi21": QI21_XHOST_ID, "i2i": I2I_XHOST_ID}
    XSELS = {"qi21": QI21_XSEL_ID, "i2i": I2I_XSEL_ID}

    def test_type_signal_root_wire_and_host_outputs(self):
        """根线+宿主镜像:[6] outputs 槽4「型名」单线扇出根线;根线端点
        [6]槽4→[7] 型名入槽;[4010] 第六出→装配子图 -20 边界出(asm_inner)。"""
        for name in self.DOMAINS:
            graph = GRAPHS[name]
            wire = TYPE_WIRE_OF_1017[name]
            root_lid, src, ss, dst, ds = wire["root"]
            assert (root_lid, src, ss, dst, ds, "STRING") in \
                {tuple(l) for l in graph["links"]}, \
                f"{name}: 型名根线 link{root_lid} 应=({src},{ss})→({dst},{ds}) STRING"
            host6 = _nodes(graph)[self.HOSTS[name]]
            assert host6["outputs"][ss]["name"] == "型名"
            type_links = host6["outputs"][ss]["links"]
            assert root_lid in type_links
            if name in ("qi21", "i2i"):
                assert len(type_links) == 2
                gate_link = next(l for l in graph["links"] if l[0] in type_links and l[3] == 504)
                assert gate_link[1:3] == [src, ss] and gate_link[4:] == [1, "STRING"]
            else:
                assert type_links == [root_lid]
            ti = _nodes(graph)[self.XHOSTS[name]]["inputs"][ds]
            assert ti["name"] == "型名" and ti.get("link") == root_lid, \
                f"{name}: [7] inputs[{ds}] 应=「型名」接根线 link{root_lid}"
            asg = _asg(graph)
            asm_lid, a_src, a_ss, a_dst, a_ds = wire["asm_inner"]
            asm_l = next(l for l in asg["links"] if l["id"] == asm_lid)
            assert (asm_l["origin_id"], asm_l["origin_slot"],
                    asm_l["target_id"], asm_l["target_slot"]) == (a_src, a_ss, a_dst, a_ds), \
                f"{name}: 装配子图内线 link{asm_lid} 应={a_src}:{a_ss}→{a_dst}:{a_ds}(型名穿界)"
            assert asg["outputs"][a_ds]["name"] == "型名" and \
                asg["outputs"][a_ds]["linkIds"] == [asm_lid], \
                f"{name}: 装配子图 outputs[{a_ds}]应=「型名」linkIds=[{asm_lid}]"

    def test_speed_select_type_name_input_wired(self):
        """[7015] 型名入槽:接子图内 accel_inner 线(-10 边界「型名」尾槽→
        选择件槽4);边界槽 linkIds 单线登记(与 boundary_inputs 表同序)。"""
        for name in self.DOMAINS:
            graph = GRAPHS[name]
            xsg = _xsg(graph)
            i_links = _sg_links(xsg)
            inner_lid, b_src, b_slot, sel_id, sel_slot = TYPE_WIRE_OF_1017[name]["spd_inner"]
            sel = _sg_nodes(xsg)[self.XSELS[name]]
            ti = next((i for i in sel["inputs"] if i.get("name") == "型名"), None)
            assert ti is not None and ti.get("link") == inner_lid, \
                f"{name}: [{self.XSELS[name]}].型名 应接加速子图内线 link{inner_lid}"
            l = i_links[inner_lid]
            assert (l["origin_id"], l["origin_slot"], l["target_id"], l["target_slot"]) \
                == (b_src, b_slot, sel_id, sel_slot), \
                f"{name}: 加速子图内线 link{inner_lid} 应={b_src}:{b_slot}→{sel_id}:{sel_slot}"
            assert xsg["inputs"][b_slot]["name"] == "型名" and \
                xsg["inputs"][b_slot]["linkIds"] == [inner_lid], \
                f"{name}: 加速子图 -10 槽{b_slot} 应=「型名」linkIds=[{inner_lid}]"

    def test_default_gear_auto_four_way_widgets(self):
        """四面 widget 默认分域(宿主 wv[0]/具名镜像/子图 widgets[0]/选择件 wv[0];
        1108 用户令:t2i=档4 PrunaAI 替换 1101 档3;i2i 无 ⑦臂维持档3;自动·按型供手选)。"""
        for name in self.DOMAINS:
            graph = GRAPHS[name]
            xsg = _xsg(graph)
            host7 = _host_of(graph, xsg)
            sel = _sg_nodes(xsg)[self.XSELS[name]]
            dmode = DEFAULT_MODE_OF[name]
            assert host7["widgets_values"][0] == dmode and \
                host7.get("widgets_values_named", {}).get("速度档位") == dmode, \
                f"{name}: 加速宿主面板「速度档位」应默认={dmode!r}(1108 分域)"
            assert xsg["widgets"][0] == dmode, \
                f"{name}: 加速子图 widgets[0] 应={dmode!r}(双写同值)"
            assert sel["widgets_values"] == [dmode], \
                f"{name}: [{self.XSELS[name]}] 选择件 wv 应=[{dmode!r}](分域默认)"

    def test_note_402_auto_gear_tokens(self):
        """Note402 双序列化同步默认 Turbo;自动按型仅为可手动选择的档位。"""
        for name in self.DOMAINS:
            note = next(n for n in GRAPHS[name]["nodes"] if n["id"] == 402)
            assert note["type"] == "MarkdownNote", f"{name}: [402] 应=MarkdownNote"
            wv0 = note["widgets_values"][0]
            text = note.get("widgets_values_named", {}).get("text")
            if name == "qi21":
                assert isinstance(text, str) and text == wv0, \
                    "qi21: Note 402 双字段应同文镜像(1017 手术 E 段)"
                for tok in ("全局首项=「0 · Turbo 8步」",
                            "本件默认=「0 · Turbo 8步」",
                            "手动选择「自动 · 按型」时",
                            "型名∈{设定卡,美宣,概念气氛图}→原生出图"):
                    assert tok in wv0, f"qi21: Note 402 缺 1017 新档 token {tok!r}"
            else:
                assert isinstance(text, str), "i2i: Note 402 应有长文字段 wvn.text"
                assert "全局首项=「0 · Turbo 8步」" in text
                assert "手动选择「自动 · 按型」时" in text
                assert "默认「0 · Turbo 8步」" in wv0
                assert "可手动选择「自动 · 按型」" in wv0
            for content in (wv0, text):
                for stale in ("全局首项=「自动 · 按型」", "全局出厂首项=「自动 · 按型」",
                              "首项=自动=全局出厂默认", "默认「自动 · 按型」",
                              "Turbo 居二/原生出图居三/viggle 居四"):
                    assert stale not in content


class TestDefaultEHybrid1101:
    """1101 用户令:默认档3混动替换 Turbo(取代 1021「全型默认 Turbo」令,历史留档)。
    **1108 用户令:t2i 默认档4 PrunaAI 6步(⑦臂=底模→mikkoani@0.6→p_q v0.2×1.0
    运行时旁路,六步原表+关CFG;六车道终评 22 分与 E 臂肉眼无差/61.0s 快 18%);
    i2i/edit 无 ⑦臂维持 1101 档3。** 1101 起 API 桥模板随画布档位值再生成=
    选中臂随模板物质化(不再依赖运行时补注;qwen21.apply_hand_speed_mode 泛化
    保留=手切他档画布的运行时兼容路,1108 分域 hand_default)。"""

    @staticmethod
    def assert_default_pruna_graph(graph, i2i=False):
        """1108 t2i 裁枝口径:档4 模板只带 ⑦Pruna 臂链(E/Turbo/viggle/原生死枝全剪)。"""
        selector = graph["7:7015"]["inputs"]
        assert selector["mode"] == MODE_P
        assert selector["latent_p"] == ["7:7112", 0]
        assert "latent_turbo" not in selector and "latent_direct" not in selector \
            and "latent_viggle" not in selector and "latent_e" not in selector
        # ⑦臂链:7034 mikkoani → 7110 Pruna LoRA(ViggleTurboLora 运行时旁路)→
        # 7111 BasicGuider 关CFG + 7113 六步原表(ViggleTurboSigmas 动态shift)→ 7112
        assert graph["7:7034"]["inputs"]["lora_name"] == "qi21-mikkoani.safetensors"
        lora = graph["7:7110"]
        assert lora["class_type"] == "ViggleTurboLora"
        assert lora["inputs"]["lora_name"] == "p_q_image_2.1_6_steps_v0.2.safetensors"
        assert lora["inputs"]["strength"] == 1.0
        assert lora["inputs"]["model"] == ["7:7034", 0]
        assert graph["7:7111"]["class_type"] == "BasicGuider"
        assert graph["7:7111"]["inputs"]["model"] == ["7:7110", 0]
        # 域感知:t2i=装配正向 4015/i2i=单参考编码 171(positive_single 域,同②⑤臂)
        assert graph["7:7111"]["inputs"]["conditioning"] == (["171", 0] if i2i else ["4015", 0])
        assert graph["7:7113"]["class_type"] == "ViggleTurboSigmas"
        assert graph["7:7113"]["inputs"]["nodes"] == "1.0, 0.925, 0.85, 0.625, 0.375, 0.125"
        smp = graph["7:7112"]["inputs"]
        assert smp["guider"] == ["7:7111", 0] and smp["sampler"] == ["7:7018", 0] \
            and smp["sigmas"] == ["7:7113", 0] and smp["noise"] == ["7:7017", 0]
        assert smp["latent_image"] == (["20", 0] if i2i else ["4", 0])  # i2i=画幅开关 latent 域
        # E/Turbo/viggle/原生 臂死枝全剪(共享噪声/欧拉=Pruna 臂自身消费,在图)
        for gone in ("7:7045", "7:7040", "7:7028", "7:7031", "7:7011", "7:7012", "7:7010"):
            assert gone not in graph, f"档4 模板不应残留他臂件 {gone}"

    def test_object_info_fixture_default_matches_node(self):
        snapshot = json.loads((_TESTS_DIR / "fixtures/qi21_object_info_snapshot.json").read_text())
        mode = snapshot["MyQi21SpeedSelect"]["input"]["required"]["mode"]
        assert mode == [[MODE_P, MODE_E, MODE_TURBO, MODE_DIRECT, MODE_VIGGLE, MODE_AUTO],
                        {"default": MODE_P}]  # 1108 六档:档4 PrunaAI 首项默认
        assert mode[0] == _speed_mod.MyQi21SpeedSelect.INPUT_TYPES()["required"]["mode"][0]

    def test_engine_metadata_default_is_e_hybrid(self):
        from engines.image_engine import qwen21

        assert qwen21.SPEC["steps"] == 6
        assert "PrunaAI" in qwen21.SPEC["description"]  # 1108 默认档4 PrunaAI(前史档3混动)
        assert "默认" in qwen21.SPEC["description"]
        assert qwen21.LAYOUT == qwen21.SPEC["layout"] == "qwen21-viggle"

    @staticmethod
    def assert_default_e_graph(graph):
        # 1101 裁枝口径:builder 按选中档物质化——档3 模板只带 E 臂链
        # (7029/7030/7031 Turbo 臂死枝被剪;1101晚 撤 turbo 后 7:7028 亦删)
        # 1101 Phase1(t2i)/Phase2(i2i) 案B:E 尾 SCA 三件→单 KSampler cfg4(7:7045)
        # ——两模板均直接物质化 KSampler 形(运行时补注器=幂等零动作/漂移重注兜底)
        selector = graph["7:7015"]["inputs"]
        assert selector["mode"] == MODE_E
        assert selector["latent_e"] == ["7:7045", 0]
        assert "latent_turbo" not in selector and "latent_direct" not in selector \
            and "latent_viggle" not in selector
        # 模型源链(1101晚 撤 turbo):7034 mikkoani → detail-fix → 7040 LazyCache
        # (fix 件号随形:t2i 模板=画布共享 7:7026;i2i 模板=自有 7:7044——按 lora_name 定位)
        assert graph["7:7034"]["inputs"]["lora_name"] == "qi21-mikkoani.safetensors"
        assert "7:7028" not in graph
        _fix_ids = [k for k, v in graph.items()
                    if v["class_type"] == "LoraLoaderModelOnly"
                    and v["inputs"]["lora_name"] == "qwen2.1-detail-fix-2.0.safetensors"]
        assert len(_fix_ids) == 0, f"E 臂 detail-fix 应旁路出模,得 {_fix_ids}"
        assert graph["7:7040"]["inputs"]["model"] == ["7:7034", 0]
        assert graph["7:7040"]["class_type"] == "LazyCache"
        assert graph["7:7040"]["inputs"]["reuse_threshold"] == 0.2
        assert graph["7:7040"]["inputs"]["start_percent"] == 0.15
        assert graph["7:7040"]["inputs"]["end_percent"] == 0.95
        e_ks = graph["7:7045"]
        assert e_ks["class_type"] == "KSampler"
        ks = e_ks["inputs"]
        assert ks["model"] == ["7:7040", 0]
        # 正向域差异保留(Q3):t2i=4015 槽0(装配正向)/i2i=171 槽0(单参考编码)
        _pos_want = ["171", 0] if "171" in graph else ["4015", 0]
        assert ks["positive"] == _pos_want, \
            f"E KSampler positive 应 {_pos_want}(fix={_fix_ids[0]}),得 {ks['positive']}"
        # 1218:E 臂负向=真编码件 7:7050(画布 [7050] 同号;prompt=装配层负面词),不再吃
        # [4015,1](FastEncode 负面出口=正向直通,cfg4 空转)
        assert ks["negative"] == ["7:7050", 0]
        _en = graph["7:7050"]
        assert _en["class_type"] == "TextEncodeQwenImage21"
        assert isinstance(_en["inputs"]["prompt"], list) and _en["inputs"]["negative_prompt"] == ""
        assert isinstance(ks["latent_image"], list) and ks["latent_image"][0] in graph
        assert ks["seed"] == ["7:7014", 0]  # seed 单源直连(1101 新增扇出)
        assert ks["steps"] == 40 and ks["cfg"] == 4.0
        assert ks["sampler_name"] == "euler" and ks["scheduler"] == "simple"
        assert ks["denoise"] == 1.0
        for gone in ("7:7041", "7:7042", "7:7043", "7:7017", "7:7018"):
            assert gone not in graph, f"E KSampler 形不应残留 SCA/共享噪声采样件 {gone}"

    @pytest.mark.parametrize("is_i2i", [False, True])
    @pytest.mark.parametrize("steps", [1, 8, 40])
    # 1123:设定卡自 1120(87a165ab)起由产线路由到官方 Turbo 8 步,该口径由
    # apps/backend/tests/test_image_gen_qwen21.py 承担;本类只覆盖其余型的默认档。
    @pytest.mark.parametrize("base_type", [entry["zh"] for entry in json.loads(BASES_JSON.read_text())["types"] if entry["zh"] != "设定卡"] + ["", None])
    def test_template_instantiation_and_mock_submit_default_e_hybrid(self, monkeypatch, is_i2i, steps, base_type):
        from comfyui import engine_manager
        from engines.image_engine import qwen21
        from image_gen import pipeline

        template = qwen21.load_template(qwen21.TEMPLATE_NAME_I2I if is_i2i else qwen21.TEMPLATE_NAME)
        original = json.dumps(template, ensure_ascii=False, sort_keys=True)
        graph = qwen21.instantiate_template(template, "离线测试", None, steps, 21, "16:9",
                                           ["offline.png"] if is_i2i else [])
        qwen21.apply_base_type(graph, base_type)
        # 1108 拉齐:两域均=档4 Pruna 臂物质化(条件/latent 域感知:t2i=4015/4,i2i=171/20)
        self.assert_default_pruna_graph(graph, i2i=is_i2i)
        submitted = []

        def offline_http(method, url, payload=None, timeout=2):
            if method == "POST" and url == "http://offline.invalid/prompt":
                assert payload is not None
                submitted.append(payload["prompt"])
                return {"prompt_id": "round14-offline"}
            assert method == "GET" and url == "http://offline.invalid/history/round14-offline"
            return {"round14-offline": {"status": {"status_str": "success"}, "outputs": {
                "8": {"images": [{"filename": "offline.png"}]}}}}

        monkeypatch.setattr(engine_manager.EngineManager, "ensure_engine_ready", lambda self: True)
        monkeypatch.setattr(qwen21, "resolve_big_files", lambda: {"comfyui_version": "0.41.2"})
        monkeypatch.setattr(qwen21, "bridge_url", lambda: "http://offline.invalid")
        monkeypatch.setattr(qwen21, "_available_node_classes", lambda: frozenset(
            qwen21.graph_node_classes(template["graph"])) | qwen21.E_HYBRID_INJECTED_CLASSES)
        monkeypatch.setattr(qwen21, "curated_node_class_packs", dict)
        monkeypatch.setattr(qwen21, "_http_json", offline_http)
        monkeypatch.setattr(qwen21, "_upload_image", lambda *args: {"name": "offline.png"})
        monkeypatch.setattr(qwen21, "_fetch_bytes", lambda *args: b"offline-mock-not-media")
        monkeypatch.setattr(pipeline, "is_generation_cancelled", lambda: False)
        result = qwen21.generate(prompt="离线测试", aspect_ratio="16:9", negative_prompt=None,
                                 steps=steps, seed=21, base_type=base_type,
                                 reference_b64="b2ZmbGluZQ==" if is_i2i else None)
        assert result == "b2ZmbGluZS1tb2NrLW5vdC1tZWRpYQ=="
        assert len(submitted) == 1
        actual = submitted[0]
        # 1108 拉齐:全型(含手型/非手型/空/None)提交图均默认档4 Pruna
        # (有手型强制=hand_default 档4,与模板默认合一幂等;两域同)
        self.assert_default_pruna_graph(actual, i2i=is_i2i)
        assert json.dumps(template, ensure_ascii=False, sort_keys=True) == original


# ── 1. 四文件在位、文件名合规(09-18 命名铁律:无 MY- 前缀、无下划线)──

class TestFilesInPlace:
    def test_all_files_exist(self):
        for name, path in WORKFLOWS.items():
            assert path.is_file(), f"QwenImage2.1 {name} 件缺失: {path}"

    def test_filenames_comply_naming_rules(self):
        for path in WORKFLOWS.values():
            stem = path.stem
            assert not stem.startswith("MY-"), f"{path.name} 残留 MY- 前缀(09-18 废止)"
            assert "_" not in stem, f"{path.name} 含下划线(命名铁律:一律连字符)"


# ── 2. 加载器契约(bf16 三件 + CLIPLoader type=qwen_image;PE 组带专属加载器)──

class TestLoaderTriple:
    def test_unet_loader_exact_file(self):
        for name, graph in GRAPHS.items():
            loaders = _by_type(graph, "UNETLoader")
            # 1119 用户令:删 8111 独立 UNET,8112 直吃主链[1] bf16
            assert len(loaders) == 1, \
                f"{name}: UNETLoader 应恰 1 个(主链[1],8111 已删)"
    def test_clip_loader_exact_file_and_type(self):
        for name, graph in GRAPHS.items():
            loaders = _by_type(graph, "CLIPLoader")
            # 通用 t2i 带 PE 组=2;道劫三件 1002 ⑬ 后=1;
            # 1119 v2 照抄皮肤件=零独立加载器,Gem ⑤b 共吃主链 [2](独立 8114 退役)
            expected = 2 if name == "t2i" else 1
            assert len(loaders) == expected, f"{name}: 主图 CLIPLoader 应恰 {expected} 个(1002 ⑬;1119 v2 零独立)"
            main = [n for n in loaders if _widget(n, 0) == CLIP_FILE]
            assert len(main) == 1, f"{name}: 主 CLIP(qwen3vl_8b_bf16_heretic)应恰 1 个"
            assert _widget(main[0], 1) == "qwen_image", \
                f"{name}: 主 CLIPLoader type 必须为 qwen_image"

    def test_pe_clip_loader_exact_file_and_type(self):
        pe_files = {"t2i": PE_CLIP_FILE, "i2i": PE_I2I_CLIP_FILE}
        for name, expected_file in pe_files.items():
            graph = GRAPHS[name]
            # 1002 ⑬:PE TE 迁入装配子图([4019])——从主图+装配子图并查恰 1
            extra = (_by_type(_asg(graph), "CLIPLoader") if _sgs(graph) else [])
            pe_clips = [n for n in (_by_type(graph, "CLIPLoader") + extra)
                        if _widget(n, 0) == expected_file]
            assert len(pe_clips) == 1, f"{name}: PE CLIPLoader 应恰 1 个(权重文件名逐字 {expected_file})"
            assert _widget(pe_clips[0], 1) == "qwen_image", \
                f"{name}: PE CLIPLoader type 必须为 qwen_image(PE 走原生 CLIPLoader 路线)"
        # 1126 提速手术:edit PE 链整段退役(9B 死支路每发必装;bf16 PE TE 在 Win
        # 盘本就不存在)——edit 主图+子图全树零 qwen3.5_9b PE TE,防回潮
        graph = GRAPHS["edit"]
        extra = _by_type(_asg(graph), "CLIPLoader")
        pe_clips = [n for n in (_by_type(graph, "CLIPLoader") + extra)
                    if str(_widget(n, 0)).startswith("qwen3.5_9b")]
        assert not pe_clips, \
            f"edit: PE 链已退役(1126 提速手术),不应残留 qwen3.5_9b PE TE,得 {[n['id'] for n in pe_clips]}"

    def test_vae_loader_exact_file(self):
        for name, graph in GRAPHS.items():
            loader_type = "VAELoaderKJ" if name in ("i2i", "edit") else "VAELoader"
            loaders = _by_type(graph, loader_type)
            # 1119 v2 照抄皮肤件:Gem ⑤b 共吃主链 [3](独立 8115 退役);
            # 1018 用户令:全域单 VAE(texture-fix);原版 qwen_image_2.1_vae_bf16 退役
            assert len(loaders) == 1, \
                f"{name}: {loader_type} 应恰 1 个(1018 单 VAE;1119 v2 零独立)"
            want = VAE_FILE
            assert _widget(loaders[0], 0) == want, \
                f"{name}: vae_name 应逐字 {want!r}"


# ── 3. KSampler 参数(cfg=1.0 / euler+simple / denoise=1.0;0929 并行化:道劫三件
#      恰 2 个采样器=直出 40(官方完整档)+viggle 359,通用 t2i 件仍 1 个 25-50)──

class TestSamplerContract:
    def test_sampler_params(self):
        """0929 S3 收装后:道劫三件采样器全居加速子图(主图零 KSampler);通用
        t2i 静态件不动(单采样器,官方 25-50 区间)。"""
        for name, graph in GRAPHS.items():
            if name == "t2i":   # 通用官方件:单采样器,官方 25-50 区间
                samplers = _by_type(graph, "KSampler")
                assert len(samplers) == 1, f"{name}: KSampler 应恰 1 个"
                wv = samplers[0]["widgets_values"]
                assert wv[K_SAMPLER_WV["cfg"]] == 1.0, f"{name}: cfg 必须恒 1.0(官方路径)"
                assert 25 <= wv[K_SAMPLER_WV["steps"]] <= 50, \
                    f"{name}: steps 应在官方区间 25-50(模板 25 起手)"
            else:   # 道劫三件(0929 S3 收装):双支路采样器=40 直出+359 viggle,全在加速子图
                # 1119 v2 照抄皮肤件:Gem ⑤b 采样=SamplerCustomAdvanced 新式栈
                # ([8114];RandomNoise+BasicGuider+KSamplerSelect+ManualSigmas),
                # 主图 KSampler 归零(1117 的 [8118] 老式例外随 v2 退役)
                assert not _by_type(graph, "KSampler"), \
                    f"{name}: 主图应零 KSampler(0929 S3+1119 v2;⑤b=SamplerCustomAdvanced 栈)"
                samplers = [n for n in _xsg(graph)["nodes"] if n["type"] == "KSampler"]
                # 1008 官方参数化(qi21)/1014 随批(i2i)/1016edit9 随批(edit):viggle 支路=官方链
                # 1101 Phase1(t2i)/Phase2(i2i·edit) 案B:E 尾+KSampler [7045] cfg4
                # (直出 cfg1+E cfg4 恰 2;三件齐装收口)
                _e_chain_of = {"qi21": QI21_E_CHAIN, "i2i": I2I_E_CHAIN, "edit": EDIT_E_CHAIN}
                if name in ("qi21", "i2i", "edit"):
                    _e_ks = _e_chain_of[name].get("sampler") == 7045
                    assert len(samplers) == (2 if _e_ks else 1), \
                        f"{name}: 加速子图内 KSampler 应恰 {2 if _e_ks else 1} 个" \
                        f"(直出{'+E混动' if _e_ks else ''};viggle=官方链),得 {len(samplers)}"
                    # 1008 用户令:σ表已提升面板(默认=9点官方表=9步满血;官方件动态 shift);
                    # 1109 用户令:qi21 σ表下沉 viggle 支路 [7020] 固化(面板摘除)——步数源随改
                    if name == "qi21":
                        _sig7020 = next(n for n in _xsg(graph)["nodes"] if n.get("id") == 7020)
                        _sigma_src = str(_sig7020["widgets_values"][0])
                    else:
                        _sigma_src = str(_xsg(graph)["widgets"][2])
                    assert len([v for v in _sigma_src.split(",") if v.strip()]) == 9, \
                        f"{name}: 默认=9点官方表(9步满血;qi21=固化 widget,i2i/edit=面板)"
                    _sp9 = [n for n in _xsg(graph)["nodes"] if n["type"] == "SplitSigmas"]
                    assert len(_sp9) == 1 and _sp9[0]["widgets_values"] == [7], \
                        f"{name}: 双段切分 step=7(7 turbo+2 base)"
                else:
                    assert len(samplers) == 2, \
                        f"{name}: 加速子图内 KSampler 应恰 2 个(直出/viggle 支路),得 {len(samplers)}"
                    assert sorted(s["widgets_values"][K_SAMPLER_WV["steps"]] for s in samplers) \
                        == sorted([STEPS_DIRECT, STEPS_VIGGLE]), \
                        f"{name}: 两支路 steps 应=40/6(面板=生效值;1002 viggle 考据)"
                # 1004 Phase D(中文负面役用户令):qi21 [7010] 直出支路 cfg 1→4=
                # 负面提示词真实参与采样;[7012] viggle 蒸馏件 cfg 恒 1(模型卡口径
                # 负向无效,加速子图 [7016] Note 注明);i2i/edit 两支路仍恒 1。
                # 1008 官方参数化:qi21 链态 cfg1 由 BasicGuider 单正条件表达(无 cfg widget)
                # 1016turbo:加速子图含官方 Turbo 链(7031 SamplerCustomAdvanced)
                # 不再蕴含 viggle 臂=链——_chain 判定改锚 viggle 臂采样器形态
                _vig_is_chain = any(
                    n["type"] == "SamplerCustomAdvanced" and n["id"] != 7031
                    for n in _xsg(graph)["nodes"])
                # cfg4→1(1017 随刀:cfg1 下负面不参与采样,1004 cfg4 负向生效旧口径
                # 退役;三件直出支路现值恒 1,链形/平铺形同值);1101 Phase1/Phase2
                # E 尾 KSampler cfg=4(案B:负向真实生效,色重消退 S=0.331)
                _e_ks = _e_chain_of[name].get("sampler") == 7045
                want_cfgs = ([1, 4] if _e_ks else [1] if _vig_is_chain else [1, 1])
                assert sorted(s["widgets_values"][K_SAMPLER_WV["cfg"]] for s in samplers) \
                    == want_cfgs, \
                    f"{name}: 支路 cfg 应={want_cfgs}(1017 随刀:原生档现值 cfg1 负向不参与" \
                    f"采样;1101 Phase1 E 尾 KSampler cfg4)," \
                    f"得 {[s['widgets_values'][K_SAMPLER_WV['cfg']] for s in samplers]}"
            for s in samplers:
                wv = s["widgets_values"]
                assert wv[K_SAMPLER_WV["sampler"]] == "euler", f"{name}: sampler 必须 euler"
                assert wv[K_SAMPLER_WV["scheduler"]] == "simple", f"{name}: scheduler 必须 simple"
                assert wv[K_SAMPLER_WV["denoise"]] == 1.0, f"{name}: denoise 必须 1.0"

    def test_qi21_steps_full_tier_40(self):
        """qi21 件 09-23 总装轮用户令『不希望25步,要完整态』:直出支路 steps 钉 40
        (官方完整档;官方区间 40-50 写进 Note);0929 并行化后 viggle 支路=359
        (0929 S3 收装后直出支路=[7] 居加速子图)。"""
        wv = _sg_nodes(_xsg(GRAPHS["qi21"]))[QI21_SAMPLER_ID]["widgets_values"]
        assert wv[K_SAMPLER_WV["steps"]] == 40, \
            f"qi21 直出支路 steps 应=40(官方完整档,用户令完整态),得 {wv[K_SAMPLER_WV['steps']]}"

    def test_seed_control_modes(self):
        """seed 控制口径(0929 并行化+S3 收装):通用 t2i 件=KSampler widget fixed
        (官方模板);道劫三件=seed 单源 PrimitiveInt(0,fixed)居加速子图,接管三支路
        (value 经 -10 seed 槽=宿主面板「seed」外露;各采样器面板 seed=摆设值不生效,
        Note 注明)——结构断言在 _assert_accel_subgraph。"""
        assert _widget(_by_type(GRAPHS["t2i"], "KSampler")[0], 1) == "fixed", \
            "t2i 件 seed 应 fixed(官方 t2i 模板口径)"
        for name, seed_id in (("qi21", QI21_SEED_ID), ("i2i", I2I_SEED_ID),
                              ("edit", EDIT_SEED_ID)):
            seed = _sg_nodes(_xsg(GRAPHS[name]))[seed_id]
            assert seed["type"] == "PrimitiveInt" and seed["widgets_values"][:2] == [0, "fixed"], \
                f"{name}: [{seed_id}] seed 单源应 0/fixed(0929 R5 单源三用,加速子图内)"


# ── 4. 链路完整性(link 双向一致、无孤儿节点、输出节点可达)─────────

class TestTopology:
    def test_links_bidirectional_consistency(self):
        for name, graph in GRAPHS.items():
            nodes = _nodes(graph)
            for link in graph["links"]:
                lid, origin_id, origin_slot, target_id, target_slot, typ = link
                origin, target = nodes[origin_id], nodes[target_id]
                assert typ == (origin.get("outputs",[{}])[origin_slot]["type"] if len(origin.get("outputs",[]))>origin_slot else "STRING"), \
                    f"{name} link{lid}: origin 槽类型不匹配"
                assert lid in (origin["outputs"][origin_slot].get("links") or []), \
                    f"{name} link{lid}: origin.outputs[{origin_slot}].links 未登记 {lid}"
                assert target["inputs"][target_slot].get("link") == lid, \
                    f"{name} link{lid}: target.inputs[{target_slot}].link != {lid}"

    def test_no_orphans_and_save_reachable(self):
        for name, graph in GRAPHS.items():
            nodes = _nodes(graph)
            savers = _by_type(graph, "SaveImage") + _by_type(graph, "MyQi21UpscaleGate")
            # 1002 衔接批㉕:qi21/i2i 增⑤放大尾档 [504] 2K 保存(直出 [8]+2K [504]
            # 双落盘);t2i(通用件)/edit 仍单存。多存档=从全部 SaveImage 回溯并集。
            want_savers = 2 if name in ("qi21", "i2i") else 1
            assert len(savers) == want_savers, \
                f"{name}: SaveImage 应恰 {want_savers} 个(㉕ 尾档双落盘口径)"
            seen, stack = set(), [s["id"] for s in savers]
            while stack:
                nid = stack.pop()
                if nid in seen:
                    continue
                seen.add(nid)
                node = nodes[nid]
                for slot_index, inp in enumerate(node.get("inputs", [])):
                    lid = inp.get("link")
                    if lid is None:
                        continue
                    origin_id = next(l[1] for l in graph["links"] if l[0] == lid)
                    stack.append(origin_id)
            # MarkdownNote=说明卡、easy showAnything=显示型端点(画布预览,无下游)——
            # 两者都是合法画布端点,不计孤儿(qi21 件 [27] 装配预览,骨承 K2 件 [62]/[86])
            display_endpoints = {"MarkdownNote", "easy showAnything",
                                 "Image Comparer (rgthree)"}  # ㉖ 对比件=纯预览端点
            # 1005 重锚:[401] MyQi21PromptPreview=OUTPUT_NODE 显示件(件级
            # OUTPUT_NODE=True=执行根,UI widget 渲染,非 SaveImage 上游属正常)
            # ——按「类声明 OUTPUT_NODE」动态豁免,自研显示件回潮不再误报
            for _t in {n["type"] for n in graph["nodes"]}:
                _cls = _load_my_node_class(_t)
                if _cls is not None and getattr(_cls, "OUTPUT_NODE", False) is True:
                    display_endpoints.add(_t)
            orphans = sorted(
                nodes[i]["type"] for i in nodes
                if i not in seen and nodes[i]["type"] not in display_endpoints
                # 1117 Gem ② 接棒:SeedVR 宿主 [503] 节点级 mode4 旁路= sanctioned
                # 僵尸尾档(输出只喂旁路对比件,零删可复活;mode 回 0+重建 [503]→[504]
                # 线即恢复可达)——mode 位门控豁免,复活即自退休
                and not (name in ("qi21", "i2i") and i == SVR2_UP
                         and nodes[i].get("mode") == 4)
                # 1025 my21fast:级联删 4015N 后其独食垫脚 Reroute(4204)出线摘空
                # ——计划钦点保留节点本体(仅摘 origin 槽);零出线=可证惰性死端,
                # 不构成可达性违例(出线非空仍按孤儿报)
                and not (nodes[i]["type"] == "Reroute"
                         and all(not (o.get("links") or []) for o in nodes[i].get("outputs", [])))
            )
            assert not orphans, f"{name}: 存在不可达 SaveImage 的孤儿节点: {orphans}"

    def test_t2i_resolution_selector_feeds_latent(self):
        for name in ("t2i",):
            graph = GRAPHS[name]
            nodes = _nodes(graph)
            selectors = _by_type(graph, "ResolutionSelector")
            assert len(selectors) == 1, f"{name}: 应含 ResolutionSelector(官方档位出宽高)"
            latent = _by_type(graph, "EmptyLatentImage")[0]
            width_in = latent["inputs"][0]
            assert width_in["name"] == "width" and width_in["link"] is not None, \
                f"{name}: EmptyLatentImage.width 必须由 ResolutionSelector.width 供给"
            origin_id = next(l[1] for l in graph["links"] if l[0] == width_in["link"])
            assert nodes[origin_id]["type"] == "ResolutionSelector", \
                f"{name}: EmptyLatentImage.width 上游必须是 ResolutionSelector"

    def test_qi21_latent_fed_by_subgraph_width_height(self):
        """qi21 件宽高链(1004 Phase D 重锚;1008 建议路清退重锚):[4018]
        MyQi21WhSuggest 画幅定值件居主图装配块旁——[4] 空潜宽高直连
        [4018].width/height(画幅规则后终值);[4018] 吃 [6] 宿主两出口:九型W/H
        (宿主槽2/3,子图内 [4013] AI扩写透传 [4010] 型默认画幅);wh_ratio/
        联动开关建议路随 1006 换装休眠、1008 整槽清退;手填宽高住 [4018]
        面板 widget([6] 面板同名控件不生效,说明卡注明)。"""
        graph = GRAPHS["qi21"]
        assert not _by_type(graph, "ResolutionSelector"), \
            "qi21 件不应再有 ResolutionSelector(写死档位表已废止,宽高随型直驱)"
        wh = _nodes(graph)[QI21_WH_ID]
        assert wh["type"] == QI21_SG_WH_CLASS, \
            f"qi21: 画幅建议器应=MyQi21WhSuggest[{QI21_WH_ID}] 居主图(1004 迁出),得 {wh['type']}"
        assert [o["name"] for o in wh["outputs"]] == ["width", "height"]
        latent = _by_type(graph, "EmptyLatentImage")[0]
        for slot, want_out in ((0, "width"), (1, "height")):
            inp = latent["inputs"][slot]
            assert inp["name"] == want_out and inp["link"] is not None, \
                f"qi21: EmptyLatentImage.{want_out} 必须由 [{QI21_WH_ID}] 建议器供给"
            link = _links(graph)[inp["link"]]
            assert (link[1], link[2]) == (QI21_WH_ID, slot), \
                f"qi21: EmptyLatentImage.{want_out} 应直连 [{QI21_WH_ID}].{want_out}(终值直驱)"
        # 1008 清退:wh_ratio/联动开关 两槽整删(建议路防回潮);建议器仅 W/H
        # 两入线溯宿主(九型W←宿主2/九型H←宿主3=[4013] AI/型宽高直通),删槽后
        # 两槽号前移(1/2→0/1)
        host_links = {l[0]: l for l in graph["links"]}
        for inp_name, host_slot, dst_slot in (("九型WIDTH", 2, 0), ("九型HEIGHT", 3, 1)):
            inp = next(i for i in wh["inputs"] if i["name"] == inp_name)
            assert wh["inputs"].index(inp) == dst_slot, \
                f"qi21: [{QI21_WH_ID}].{inp_name} 删槽后应居槽{dst_slot}(1008 槽号前移)"
            l = host_links[inp["link"]]
            assert (l[1], l[2]) == (QI21_HOST_ID, host_slot), \
                f"qi21: [{QI21_WH_ID}].{inp_name} 应接 [6] 宿主槽{host_slot},得 ({l[1]},{l[2]})"
        wh_names = {i["name"] for i in wh["inputs"]}
        for gone in ("wh_ratio", "联动开关"):
            assert gone not in wh_names, \
                f"qi21: [{QI21_WH_ID}].{gone} 应已整槽清退(1008 建议路删除,防回潮)"
        # 手填宽高=纯 widget(未接线不入 inputs[];真控件住 [4018],缺省 0=跟型)
        wh_wvn = wh.get("widgets_values_named", {})
        assert wh_wvn.get("手动宽") == 0 and wh_wvn.get("手动高") == 0, \
            f"qi21: [{QI21_WH_ID}] 手动宽高应缺省 0=跟型,得 {wh_wvn}"
        assert wh.get("widgets_values") == [0, 0, 0, 0], \
            f"qi21: [{QI21_WH_ID}] widgets_values 应=四槽缺省 [0,0,0,0](1008 清退后)," \
            f"得 {wh.get('widgets_values')}"
        # 子图侧:width/height 输出=[4010] 九型 W/H 原样直通(1004 后不经建议器,
        # 建议逻辑整体迁主图 [4018])
        sg_nodes, sg_links = _qi21_sg_nodes(graph), _qi21_sg_links(graph)
        for out_slot, want_out in ((2, "width"), (3, "height")):
            io = _qi21_sg(graph)["outputs"][out_slot]
            assert io["name"] == want_out
            oid, _oslot = _qi21_trace_origin(sg_nodes, sg_links, io["linkIds"][0])
            assert oid == QI21_SG_PE_RW, \
                f"qi21: 子图 {want_out} 输出应溯至 [{QI21_SG_PE_RW}] AI扩写转发(1006 八轮)"


# ── 5. 画布纪律(前端格式必需字段、groups 全带 id、横向排版、说明 Note)──

class TestCanvasDiscipline:
    def test_frontend_format_required_fields(self):
        for name, graph in GRAPHS.items():
            for field in ("nodes", "links", "groups"):
                assert isinstance(graph.get(field), list), \
                    f"{name}: 前端格式必需字段 {field} 缺失或非数组"
            assert "schemaVersion" not in graph and "graph" not in graph, \
                f"{name}: 画布流不得混入桥 API 格式字段(schemaVersion/graph)"

    def test_id_counters_not_below_actual_max(self):
        """id 分配器真值锚(09-23 round7 edit-pe E2E 红根因):last_node_id/
        last_link_id 不得小于全图实存最大 id(根图+子图一并计入)。
        新前端(v0.37+)configure 用这两个字段播种 id 分配器,配置期已注册的
        链接不回抬计数器——陈旧即画布下一次接线 mint 出撞车 id,linkStore
        拒登(console: Link N belongs to graph …cannot overwrite it),
        connect 返回 null。计数器高于 max 合法(删除只减 max 不减计数器),
        故断言为 ≥ 而非 ==。治愈/重算脚本:apps/build/scripts/
        workflow_id_counters_heal.py(幂等,跳过官方模板)。"""
        for name, graph in GRAPHS.items():
            node_ids = [n["id"] for n in graph["nodes"]]
            link_ids = [l[0] for l in graph["links"]]
            for sg in graph.get("definitions", {}).get("subgraphs", []):
                node_ids += [n["id"] for n in sg["nodes"]]
                link_ids += [l["id"] for l in sg["links"]]
            assert graph.get("last_node_id", 0) >= max(node_ids), \
                f"{name}: last_node_id={graph.get('last_node_id')} < 实存最大节点 id {max(node_ids)}(id 分配器将撞车)"
            assert graph.get("last_link_id", 0) >= max(link_ids), \
                f"{name}: last_link_id={graph.get('last_link_id')} < 实存最大链接 id {max(link_ids)}(画布接线将撞车)"

    def test_groups_all_carry_id(self):
        for name, graph in GRAPHS.items():
            assert graph["groups"], f"{name}: 应有分组(引擎 1.53 契约:缺 id 只活第一个)"
            for group in graph["groups"]:
                assert isinstance(group.get("id"), int), \
                    f"{name}: group {group.get('title')!r} 缺 id 字段(缺 id 只活第一个)"
            if graph.get("definitions", {}).get("subgraphs"):
                for sg in graph["definitions"]["subgraphs"]:
                    if name == "qi21":
                        # 1005 重锚:用户手改布场回填「PE 扩写组」组框(罩 [4013] PE改写
                        # +[4019] PE专属TE+[4020] thinking 预览 三件组)——装配子图组框
                        # 恰 1 枚且带整型 id;加速子图仍全域清空=恰 0(1001 ③ 口径存续)
                        if "提示词类型优化" in sg["name"]:
                            assert len(sg["groups"]) == 0, \
                                f"qi21: 装配子图 groups 应恰 0(1006 四轮:PE 扩写组围栏退役),得 {len(sg['groups'])}"
                        elif sg["name"] == ACCEL_SG_NAME:
                            # 1008 用户令:加速子图重新分组(推翻 1001 ③「不要分组」)
                            # 1017up4:分组令域=加速子图(超分四法四定义=蓝图极简形
                            # groups 恒空,施工回执钉死,不入本令)
                            assert sg["groups"], \
                                f"qi21: 加速子图[{sg['name'][:8]}] 应分组(1008 令)"
                            for group in sg["groups"]:
                                assert isinstance(group.get("id"), int), \
                                    f"qi21: 子图 group {group.get('title')!r} 缺 id 字段"
                        elif sg["name"] == T2I_WASH_SG_NAME:
                            # 1022 洗底子图:蓝图极简形 groups 恒空(壳即子图无内组)
                            assert not sg["groups"], \
                                f"qi21: 洗底子图 groups 应恰 0(1022 蓝图极简形),得 {sg['groups']}"
                        else:
                            # 1017up4 超分四法定义+1107 二采精修:groups 恰 0(蓝图极简形)
                            assert sg["name"] in {UP4[t]["name"] for t in "D"} and not sg["groups"], \
                                f"qi21: 子图[{sg['name'][:12]}] groups 应恰 0(1017up4 蓝图极简形),得 {sg['groups']}"
                        continue
                    # 1017up4:超分四法定义(i2i 亦入)+2022 洗底④b(t2i/i2i):groups 恒空=蓝图极简形
                    if sg["name"] in {UP4[t]["name"] for t in "D"} | {T2I_WASH_SG_NAME}:
                        assert not sg["groups"], \
                            f"{name}: 子图[{sg['name'][:12]}] groups 应恰 0(蓝图极简形)"
                        continue
                    assert sg["groups"], f"{name}: 子图应有分组"
                    for group in sg["groups"]:
                        assert isinstance(group.get("id"), int), \
                            f"{name}: 子图 group {group.get('title')!r} 缺 id 字段"

    def test_horizontal_layout_no_vertical_tower(self):
        """每条连线 target.x > origin.x:数据流恒向右=每链横向一行,纵塔不可过。
        子图内部同判(边界线以子图 IO 槽 pos 为端点;0929 S3 作用域口径:t2i/i2i
        两子图全域判——生成器自查三域循环;edit 子图内部=S5 终排工序,生成器
        4e 最小口径仅零重叠/零负区(research/s3-edit §6),恒向右暂不判,如实记)。
        0928 PE 迁子图轮:qi21 冻结回流线 link34 [141]→[40].提示词随架构消灭
        (PE 链收进子图,提示词全程子图内)——四件左向线一律恒 0,旧单点豁免退役。
        1003 甲案(i2i/edit 宿主层重排):两件主图左向线改豁免集形态锚定——新标准
        图像输入列=合法先导列,主图零左向线,豁免集恒空;扩容即红(布局回退哨兵,
        t2i 侧 de7149b 子图豁免集同款口径;qi21/t2i 主图保持逐线直断)。"""
        for name, graph in GRAPHS.items():
            nodes = _nodes(graph)
            # 1015 用户手工重排:[4] 右移过 [6] 后画幅回送臂 229/230 右向化——
            # i2i 豁免集就此退役恒空(改善非回退;主图全域恒向右)
            # 1117 Gem ② 接棒:⑤b 组框=三列纵排岛(守卫列/加载器列/超分列)+出口
            # 回送既有 [504](右到左)——岛内 20 线(8217-8236)横流纪律豁免,
            # 锚定集扩容即红(岛外回潮仍逐线直断)
            gem_island = ({l[0] for l in GEM_TAIL_LINKS}
                          if name in ("qi21", "i2i") else set())
            host_allowed: set[int] = set()
            if name == "edit":
                # 1126 提速手术紧凑化:三组同列竖喂线豁免集显式锚定(10→16 主图/
                # 11→17 参考图/400→6 指令,组内纵向顺位);扩容即红(布局回退哨兵)
                host_allowed = {1, 2, 15}
            host_leftward: list[int] = []
            for link in graph["links"]:
                origin, target = nodes[link[1]], nodes[link[3]]
                ok = target["pos"][0] > origin["pos"][0] or link[0] in gem_island
                if name in ("i2i", "edit"):
                    if not ok:
                        host_leftward.append(link[0])
                    continue
                assert ok, (
                    f"{name} link{link[0]}: {origin['type']}→{target['type']} "
                    f"未向右({origin['pos']} → {target['pos']}),纵向塔违规"
                )
            if name in ("i2i", "edit"):
                assert set(host_leftward) == host_allowed, (
                    f"{name} 主图左向线集 {sorted(set(host_leftward))} ≠ 豁免集 "
                    f"{sorted(host_allowed)}(1003 甲案新标准:图像输入列=先导列,"
                    f"骨架横向单向流;1015 用户重排后全域豁免集恒空;扩容即红)"
                )
            for sg in graph.get("definitions", {}).get("subgraphs", []):
                if name == "edit":
                    continue   # edit 子图内部恒向右=S5 终排工序(生成器 4e 口径)
                i_nodes = {n["id"]: n for n in sg["nodes"]}
                # 1005 重锚:qi21 装配子图唯一左向(同列)线=link308([4019] PE专属TE
                # →[4013] PE改写 同列直供,用户手定布场)——豁免集显式锚定,
                # 扩容即红(布局回退哨兵),其余全域(含加速子图/i2i 两子图)恒向右。
                leftward = []
                for l in sg["links"]:
                    ox = sg["inputs"][l["origin_slot"]]["pos"][0] \
                        if l["origin_id"] == -10 else i_nodes[l["origin_id"]]["pos"][0]
                    tx = sg["outputs"][l["target_slot"]]["pos"][0] \
                        if l["target_id"] == -20 else i_nodes[l["target_id"]]["pos"][0]
                    if tx <= ox:
                        leftward.append(l["id"])
                # 1005 重锚:qi21 装配子图恰 1 条同列竖喂线 link308=[4019] PE专属TE
                # →[4013] PE改写(用户手定布场:[4019] 居 [4013] 正下方直供 clip);
                # 加速子图与 i2i 子图仍全域零左向线。扩容即红
                # 1006 重锚:API版PE 换装,[4019] PE专属TE 退役(扩写大脑=LM Studio
                # 常驻服务)——豁免集恒空;加速子图与 i2i 子图仍全域零左向线
                allowed = set()
                assert set(leftward) == allowed, (
                    f"{name} 子图[{sg['name'][:8]}] 左向线集 {sorted(set(leftward))} ≠ 豁免集 "
                    f"{sorted(allowed)}(1006 重锚:豁免集恒空)"
                )

    def test_usage_note_with_parameter_bible(self):
        # 0927 勘案修账①:四件说明统一官方逐字(This is an RGBA format image…,
        # 双源=官方模板 Note+qi21-edit Note;旧缩写版常量 RGBA_HEAD_OFFICIAL 退役)
        rgba_token = {
            "qi21": RGBA_HEAD, "t2i": RGBA_HEAD, "edit": RGBA_HEAD,
            # 1008 重锚:i2i 卡 RGBA 句式随 10-04 中文化改中文头句(RGBA_HEAD_ZH,
            # 真源=qi21_bases.json rgba 节热读;英文官方头句在卡内仅以退役点名形
            # 留档);edit 仍对拍英文官方头句([4014] widgets 实值双源)。
            "i2i": RGBA_HEAD_ZH,
        }
        for name, graph in GRAPHS.items():
            notes = _by_type(graph, "MarkdownNote")
            assert notes, f"{name}: 应有 MarkdownNote 使用说明(禁大标题横幅,说明卡合法)"
            text = _md_note_text(notes[0])
            assert "cfg 恒 1" in text, f"{name}: 说明缺参数圣经要点(cfg 恒 1)"
            assert rgba_token[name] in text, \
                f"{name}: 说明缺 RGBA 透明句式原文({rgba_token[name]!r})"
            assert "qwen-image-2-1-prompter" in text, \
                f"{name}: 说明缺已装提示词技能 qwen-image-2-1-prompter 提示"
            assert not text.lstrip().startswith("# "), \
                f"{name}: 说明以一级大标题开幅(画布禁大标题横幅)"


# ── 6. edit 件专属契约(双图预缩输入、官方换装例句、resolution=0、latent 双路)──

class TestEditContract:
    def test_textencode_has_two_image_inputs_wired(self):
        """0929 S3:双编码器随装配段收进 [40] 装配子图;图像经 -10 image_1/image_2
        边界槽←主图预缩件 [16]/[17](0928 黑图修复:+[43] 单参考编码=加速档正源,
        仅 image_1)。"""
        graph = GRAPHS["edit"]
        asg = _asg(graph)
        sg_nodes, sg_links = _sg_nodes(asg), _sg_links(asg)
        encoders = {n["id"]: n for n in sg_nodes.values()
                    if n["type"] in TE_CLASSES}  # 1025 并集:术后两件=MyQi21FastEncode
        assert sorted(encoders) == [4015, EDIT_TE1], \
            f"edit 装配子图应恰 2 个 TE(并集域;1025 术后=[4015] 双参考+[{EDIT_TE1}] 单参考 均 MyQi21FastEncode),得 {sorted(encoders)}"
        m_nodes, m_links = _nodes(graph), _links(graph)
        host = _host_of(graph, asg)

        def _boundary_main_origin(inp):
            l = sg_links[inp["link"]]
            assert l["origin_id"] == -10, "编码器图像上游应为 -10 边界槽"
            bname = asg["inputs"][l["origin_slot"]]["name"]
            hi = next(i for i in host["inputs"] if i["name"] == bname)
            return m_links[hi["link"]][1]

        for img in ("images.image_1", "images.image_2"):
            inp = next(i for i in encoders[4015]["inputs"] if i["name"] == img)
            assert inp.get("link") is not None, f"[6] 主编码 {img} 应接线"
            src = m_nodes[_boundary_main_origin(inp)]
            assert src["type"] == "ImageScaleToTotalPixels", \
                f"[6] {img} 上游应预缩件(经边界←主图,research/15 §4),得 {src['type']}[{src['id']}]"
        te1 = encoders[EDIT_TE1]
        assert not any(i["name"] == "images.image_2" for i in te1["inputs"]), \
            f"[{EDIT_TE1}] 单参考编码不得带 image_2(双参考即黑图根因)"
        img1 = next(i for i in te1["inputs"] if i["name"] == "images.image_1")
        assert _boundary_main_origin(img1) == 16, \
            f"[{EDIT_TE1}].image_1 上游应预缩A[16](与 [6] 同图同缩,经边界)"

    def test_input_images_prescaled_dual_tier(self):
        """输入图预缩(0923-r16 吸收 research/14 §4-1 + research/15 §4-4,两档均标
        P1 并入 R16):LoadImage 后接 ImageScaleToTotalPixels(lanczos·32 倍数),
        画布 1.5MP/参考图 1.0MP——控显存+稳输入尺寸(速度与输入图强相关)。"""
        graph = GRAPHS["edit"]
        scales = {n["id"]: n for n in _by_type(graph, "ImageScaleToTotalPixels")}
        assert sorted(scales) == list(EDIT_SCALE_IDS), \
            f"预缩件 id 应 {list(EDIT_SCALE_IDS)},得 {sorted(scales)}"
        nodes, links = _nodes(graph), _links(graph)
        for sid in EDIT_SCALE_IDS:
            s = scales[sid]
            assert s["widgets_values"][0] == "lanczos" and s["widgets_values"][2] == 32, \
                f"[{sid}] 预缩应 lanczos·resolution_steps=32"
            assert nodes[links[s["inputs"][0]["link"]][1]]["type"] == "LoadImage", \
                f"[{sid}] 预缩上游应为 LoadImage"
        assert scales[EDIT_SCALE_IDS[0]]["widgets_values"][1] == 1.5, "画布预缩应 1.5MP"
        assert scales[EDIT_SCALE_IDS[1]]["widgets_values"][1] == 1.0, "参考图预缩应 1.0MP"

    def test_prompt_is_daojie_zh_sample(self):
        """1003 样例换中国域(用户令「项目全是中国的」):默认指令=道劫中文单图
        (背景改水墨,=m1z 实测口径逐字),弃官方英文换装例句。"""
        graph = GRAPHS["edit"]
        encoder = _sg_nodes(_asg(graph))[4015]
        assert _widget(encoder, TE_WV["prompt"]) == "", \
            "09-23 PE 组轮起直写指令收进常量件,主编码 prompt widget 应清空"
        origins = _resolve_default_string_origins(graph)
        assert sorted(origins) == [EDIT_PSM_B_ID], \
            f"直写路应恰 1 个源=[{EDIT_PSM_B_ID}] 原始用户词(主图,经宿主指令槽),得 {sorted(origins)}"
        prompt = _widget(next(iter(origins.values())), 0)
        assert "<image1>" in prompt, "默认 prompt 应点名 <image1>(中文单图样例)"
        assert "image2" not in prompt, "默认样例为单图指令,不应点名 <image2>"
        for token in ("水墨", "背景", "保持完全不变"):
            assert token in prompt, f"默认 prompt 应为道劫中文样例(含「{token}」)"
        assert _widget(encoder, TE_WV["resolution"]) == 0, \
            "edit 件 resolution 应=0(不重采样,仅取整 32 倍数,输出跟随 image_1)"

    def test_load_images_are_daojie_samples(self):
        """1003:样例双槽=道劫人物(同图占位;官方外国样例退役)。"""
        images = sorted(
            _widget(n, 0) for n in _by_type(GRAPHS["edit"], "LoadImage")
        )
        assert images == ["daojie-char-1003.png", "daojie-ref-1003.png"], \
            f"edit 件应预填道劫样例双槽(人物+参考位占位),得 {images}"

    def test_latent_dual_path_switch(self):
        """④latent 双路(1126 提速手术重锚:默认翻空潜快档,四发实弹 V3=71s/
        V4=25.1s):PrimitiveBoolean[19]→ComfySwitch,**true=EmptyLatent[4] 空潜
        (默认快档;宽高←[54] GetImageSize 随主图,双参考编码 [4015] 在 PrunaAI
        档下整支 lazy 跳过)**/false=装配宿主.latent(编码潜慢档,原 0923-r16
        默认留档可切);出开关经主图 [26] 喂加速宿主.latent;②QwenImage21Cache
        (auto)恒挂 UNETLoader→加速宿主 model。"""
        graph = GRAPHS["edit"]
        nodes, links = _nodes(graph), _links(graph)
        pb = _by_type(graph, "PrimitiveBoolean")
        assert sorted(n["id"] for n in pb) == [EDIT_PBM_ID], \
            f"应恰 1 个 PrimitiveBoolean([19] 潜源),得 {sorted(n['id'] for n in pb)}"
        assert all(n["widgets_values"][0] is True for n in pb), \
            "潜源开关默认必须 true(空潜快档,1126 提速手术)"
        sw = nodes[EDIT_LATENT_SW_ID]
        assert sw["type"] == "ComfySwitchNode" and sw["outputs"][0]["type"] == "LATENT", \
            "画幅开关应为 LATENT 泛型 ComfySwitchNode"
        assert links[sw["inputs"][0]["link"]][1] == 6, \
            "on_false 上游应装配宿主[6].latent(编码潜慢档留档)"
        asg = _asg(graph)
        lat_l = asg["outputs"][2]
        assert lat_l["name"] == "latent" and \
            _sg_nodes(asg)[_sg_links(asg)[lat_l["linkIds"][0]]["origin_id"]]["type"] \
            in TE_CLASSES, \
            "装配子图 latent 输出应溯至 [4015].latent(编码潜慢档;1025 术后 TE=MyQi21FastEncode)"
        el = nodes[links[sw["inputs"][1]["link"]][1]]
        assert el["type"] == "EmptyLatentImage" and el["id"] == EDIT_EL_ID, \
            "on_true 上游应 EmptyLatentImage(空潜快档)"
        assert nodes[links[sw["inputs"][2]["link"]][1]]["id"] == EDIT_PBM_ID, \
            "潜源开关 switch 槽应接 PrimitiveBoolean"
        # [54] GetImageSize:主图缩放[16]→[54]→[4].width/height(空潜尺寸随主图)
        gid = 54
        g_node = nodes[gid]
        assert g_node["type"] == "GetImageSize", f"[{gid}] 应为 GetImageSize"
        assert links[g_node["inputs"][0]["link"]][1] == 16, \
            "[54].image 上游应主图缩放 [16](画幅随主图)"
        g_out = {(links[l][3], links[l][4]) for l in
                 (g_node["outputs"][0]["links"] + g_node["outputs"][1]["links"])}
        assert (EDIT_EL_ID, 0) in g_out and (EDIT_EL_ID, 1) in g_out, \
            f"[54] width/height 应分别接 [4].width/.height,得 {g_out}"
        # 加速宿主.latent←[20] 画幅开关(经边界,子图内三支路同源)
        assert (26, EDIT_LATENT_SW_ID, 0, EDIT_XHOST_ID, 4, "LATENT") in \
            {(l[0], l[1], l[2], l[3], l[4], l[5]) for l in graph["links"]}, \
            "加速宿主.latent 应←[20] 画幅开关出(link26,D4 边界)"
        # ② Cache 恒挂 UNETLoader→加速宿主(0929 S3:采样器全在加速子图)
        cache = _by_type(graph, "QwenImage21Cache")
        assert len(cache) == 1 and cache[0]["widgets_values"] == ["auto", "default"], \
            "edit 件应恰 1 个 QwenImage21Cache(auto/default)"
        up = links[cache[0]["inputs"][0]["link"]][1]
        dn = links[cache[0]["outputs"][0]["links"][0]]
        assert nodes[up]["type"] == "UNETLoader" and dn[3] == EDIT_XHOST_ID, \
            "QwenImage21Cache 必须挂 UNETLoader→加速宿主.model(0929 S3 收装口径)"

    def test_lora_slot_present_and_bypassed(self):
        """0929 S3 收装:LoRA/支路/选择件/seed 全居加速子图([58] 宿主,[7]Cache
        MODEL 单线入/LATENT 单线出→[9]);注入式 MODEL/steps/latent 开关农场全拆;
        默认档=原生出图 干跑零 LoRA(懒选择;1002 ⑱ 曾翻 Fun-Acc,R2 修复轮随 F3
        白图回退——Fun-Acc×edit 实弹两 seed 全透空白);T8 model=Cache 直连(经边界);
        0928 黑图修复正源分线:支路0=[6] 双参考(positive)/支路1·2=[43] 单参考
        (positive_single),正源分线经装配宿主边界直连加速宿主(link68/69);
        TE-Speed 槽不加(3c 死,D4 归档)。"""
        graph = GRAPHS["edit"]
        nodes, links = _nodes(graph), _links(graph)
        got = {(l[0], l[1], l[2], l[3], l[4], l[5]) for l in graph["links"]}
        for want in [  # D4 edit 列边界:主图骨架六线(三源→宿主,宿主→解码)
            (40, 9, 0, EDIT_XHOST_ID, 0, "MODEL"),        # [9]Cache.model → 宿主.model(⑫:7→9)
            (68, 6, 0, EDIT_XHOST_ID, 1, "CONDITIONING"),  # [6].positive → 宿主.positive
            (69, 6, 3, EDIT_XHOST_ID, 3, "CONDITIONING"),  # [6].positive_single → 宿主.positive_single(1016edit9 序对齐)
            (8, 6, 1, EDIT_XHOST_ID, 2, "CONDITIONING"),   # [6].negative → 宿主.negative(1016edit9 序对齐)
            (26, 20, 0, EDIT_XHOST_ID, 4, "LATENT"),       # [20] 画幅开关 → 宿主.latent
            (52, EDIT_XHOST_ID, 0, 5, 0, "LATENT"),        # 宿主.LATENT → [5].samples(⑫:9→5)
        ]:
            assert want in got, f"edit 加速边界接线缺: link{want[0]}"
        _assert_accel_subgraph(
            graph, "edit",
            xsg_uuid=EDIT_XSG_UUID, host_id=EDIT_XHOST_ID, sel_id=EDIT_XSEL_ID,
            ks_direct=7010, ks_viggle=EDIT_SAMPLER_VIG_ID, lora_id=EDIT_LORA_ID,
            turbo_chain=EDIT_TURBO_CHAIN, seed_id=EDIT_SEED_ID, save_id=8,
            model_src_id=9, latent_src_id=EDIT_LATENT_SW_ID,
            pos_direct="positive", pos_accel="positive_single",
            # 1016edit9:viggle 臂整簇换血 9 步双段(自 i2i 蓝图;边界八槽+σ表;
            # Fix×0.5 实验臂不入 edit;噪声/采样器并流共享 7017/7018)
            boundary_inputs=[("model", "MODEL"), ("positive", "CONDITIONING"),
                             ("negative", "CONDITIONING"), ("positive_single", "CONDITIONING"),
                             ("latent", "LATENT"), ("速度档位", "COMBO"), ("seed", "INT"),
                             ("σ表", "STRING")],
            host_inputs=[("model", True, False), ("positive", True, False),
                         ("negative", True, False), ("positive_single", True, False),
                         ("latent", True, False), ("速度档位", False, True), ("seed", False, True),
                         ("σ表", False, True)],
            viggle_class="SamplerCustomAdvanced", viggle_chain=QI21_VIG_CHAIN,
            lora_class="ViggleTurboLora",
            panel_extra=tuple(QI21_ACCEL_PANEL_DEFAULT),
            te1_asg=EDIT_TE1,
            style_lora=QI21_STYLE_LORA_ID,  # 1018inkling 用户令:入口水墨 LoRA [7034]×0.3 三支路共吃
            e_chain=EDIT_E_CHAIN,  # 1101 Phase2:E尾 KSampler 三件(同 i2i 收口;fix=自有 7044←7034)
            direct_lora=EDIT_FIX_LORA_ID,  # 1101 Phase2 Q1(裁定=是):原生臂补挂 Fix(7044→7010,
                                           # 7034 直连旧链拆;fix 服务两臂=原生+混动,对齐 t2i/i2i 口径)
            # 1101 用户令「qi21-edit 也要默认使用 3 · 混动 40步+缓存 加速」:edit
            # 默认翻档3(EDIT_DEFAULT_MODE=MODE_E;1002 R2 Fun-Acc 回退与 1016turbo
            # 承位两笔旧口径翻篇留档),默认态断言随 EDIT_DEFAULT_MODE 走
            default_mode=EDIT_DEFAULT_MODE,
            pruna_chain={"lora": 7110, "guider": 7111, "sigmas": 7113, "sampler": 7112},
            banned_main_types=("easy compare", "KSampler", "LoraLoaderModelOnly",
                               SPEED_SELECT_CLASS, "PrimitiveInt"),
            # T8_CLASS 随 FunAcc 臂退役(1016turbo)出禁面——主图禁面不增官方
            # 采样件类型,T8 不回主图由 census 断言双保险
            # 旧注入式件 id 锚(0929 并行化拆除):40 出册——0929 S3 起该 id=
            # 装配宿主(D9 承 t2i 装配段惯例),非旧开关件;38/39/41/42/50/51 仍锁
            gone_main_ids=(EDIT_LORA_PB_ID, EDIT_LORA_SW_ID, 33, 34, 35,
                           38, 39, 41, 42, 50, 51))
        # 0928 黑图修复硬约束(research/03 §7.2):支路0 正源≠支路1/2(双参考 vs 单参考,
        # 已由边界 link68←槽0/link69←槽3 两异源槽位锁);单参考编码不带 image_2
        asg = _asg(graph)
        pos_io = {o["name"]: o for o in asg["outputs"]}
        assert pos_io["positive"]["linkIds"] != pos_io["positive_single"]["linkIds"], \
            "双参考/单参考输出应互异分线"
        assert not any(i["name"] == "images.image_2"
                       for i in _sg_nodes(asg)[EDIT_TE1]["inputs"]), \
            f"[{EDIT_TE1}] 单参考编码不得带 image_2(双参考即黑图根因)"
        # VAE 顶通道(R26.4 随迁;0929 S3 [28] 迁位让宿主 clip/vae 走廊):VAE→[28]→[29]→VAEDecode
        va, vb = nodes[EDIT_RR_V_A_ID], nodes[EDIT_RR_V_B_ID]
        assert va["type"] == "Reroute" and vb["type"] == "Reroute", \
            "edit 应含 VAE 顶通道双拐点(R26.4 随迁)"
        assert nodes[links[va["inputs"][0]["link"]][1]]["type"] == "VAELoaderKJ", \
            "VAE 顶通道首拐点上游应为已验证的 CPU/FP32 VAELoaderKJ"
        assert links[vb["outputs"][0]["links"][0]][3] == 5, \
            "VAE 顶通道末拐点应落 VAEDecode[5](⑫ [9]→[5])"

    def test_steps_panel_is_effective_value(self):
        """0929 并行化(R6):steps 联动机构拆除——步数回归各支路 KSampler widget
        (加速子图内 [8]=40 官方完整档/[56]=359),零摆设值零连线驱动;此处锁旧
        steps 联动件 id 全不在主图(防重跑回退),结构断言在共用断言器。"""
        nodes = _nodes(GRAPHS["edit"])
        for gone in (33, 34, 35):
            assert gone not in nodes, \
                f"edit: 旧 steps 联动件 [{gone}] 应已拆除(0929 并行化)"
        # 1016edit9:viggle 臂=SamplerCustomAdvanced 双段(非 KSampler);1101 Phase2
        # 案B:E 尾+KSampler [7045]——子图内 KSampler=直出+E混动 两件恒 40
        assert sorted(n["widgets_values"][K_SAMPLER_WV["steps"]]
                      for n in _sg_nodes(_xsg(GRAPHS["edit"])).values()
                      if n["type"] == "KSampler") == [STEPS_DIRECT] * 2

    def test_note_three_mode_accel_and_dependency_warning(self):
        """0929 S3 收装 Note 锚:加速子图=宿主 [58] 双击进入(三支路+viggle LoRA+
        选择件+seed 全在内;面板=速度档位+seed;懒执行 check_lazy_status 子图环境
        生效)+turbo LoRA 文件依赖警示(缺 qwen_image_2.1_turbo_lora_avg_rank_178_bf16
        文件降级=切 1/2 档(1016turbo:断言 token「降级」不变;旧 Fun-Acc 插件依赖
        警示+T8 事实(无负面槽/model=Cache 直连/绝不吃 viggle LoRA)已随臂退役,
        旧档序 0=Fun-Acc/1=直出/2=viggle 为 1008 历史锚注))。
        Note 被重跑回退即红。"""
        note = _by_type(GRAPHS["edit"], "MarkdownNote")[0]["widgets_values"][0]
        for token in EDIT_PARALLEL_NOTE_TOKENS:
            assert token in note, f"edit Note 缺三支路并行要点: {token!r}"
        # 0928 黑图修复:单参考正源要点(随迁新文案)
        for token in ("单参考正源", "崩纯黑", "唯一色=1", "[4016]", "零改动"):  # ⑫:[43]→[4016]
            assert token in note, f"edit Note 缺 0928 单参考正源要点: {token!r}"
        # 0929 旧注入式文案不得回潮(生成器重跑回退即红;只挑旧文案独有词)
        for stale in ("[41]", "[42]", "默认改 11"):
            assert stale not in note, f"edit Note 残留旧注入式文案: {stale!r}"

    def test_no_custom_titles_on_core_nodes(self):
        """节点标题铁律(0923-r16 立「核心零 title」;**1002 大轮 ⑤⑧+prd ⑨补
        用户裁定推翻**:edit 全节点空标题清欠=补「[编号] 功能·类型/自研」带号
        双名,与 t2i/i2i 同款 UI 三件一致;历史 0923-r16 铁律废止,见 git 史)。"""
        import re as _re
        graph = GRAPHS["edit"]
        for sg in _sgs(graph):
            for n in sg["nodes"]:
                title = n.get("title")
                assert isinstance(title, str) and _re.match(r"^\[\d+\] ", title), \
                    f"edit 子图节点 [{n['id']}]{n['type']} title 应带号双名,得 {title!r}"
        for n in graph["nodes"]:
            title = n.get("title")
            assert isinstance(title, str) and _re.match(r"^\[\d+\] ", title), \
                f"edit 主图节点 [{n['id']}]{n['type']} title 应带号双名,得 {title!r}"
        assert _sg_nodes(_xsg(graph))[EDIT_XSEL_ID]["title"] == \
            "[7015] 出图速度选择·自研", "选择件 title 三件同名(⑤⑧)"


# ── 6c. daojie 件专属契约 TestDaojieContract(道劫五件套长文/DNA 实词/零质量词)
# 已随道劫直写旧件 09-23 午退役删除;qi21 件的道劫装配断言见 TestQi21SubgraphContract。──

# ── 6e. qi21 件专属契约(装配子图:子图在场+外露参数+库↔工作流底座互锁)──
# 结构(幂等脚本 apps/build/scripts/qi21_daojie_t2i_0923.py 驱动;子图契约=
# docs/comfyui-kb/子图工作流工程契约.md:groups int id、IO linkIds 逐项登记、
# 内部 links 对象格式、装载稳定序):


def _qi21_truth():
    """库 05(②层=09-23 美化版)解析(独立于生成器实现,双记账互锁)。

    返回 (types, const_a):types=[(zh, subject, base, constant_text)];
    constant_text=子图底座常量应有全文=②美化版底座(+常量B·人物系增量四锁)+④配色行。
    canon-json 逐字锚已废止(型名/顺序仍对齐 daojie_bases.json zh)。"""
    md = PROMPT_LIB.read_text(encoding="utf-8")
    bases = _canon_types()   # 1004:daojie_bases.json 并入 qi21_bases.json types 前 10(1015 十型)
    zh_order = [b["zh"] for b in bases]
    fences = re.findall(r"```text\n(.*?)\n```", md.split("## 三、")[0], re.S)
    # 1004 Phase A:美术风格底座常量 拆正负双围栏(fences[1]=正向全文/fences[2]=负面词,
    # 负面词进负向编码器);常量B(衣褶四段)随拆位后移=fences[3]
    assert len(fences) >= 4, "库 §二 常量围栏不足(装配顺序+美术风格底座常量正/负+常量B)"
    const_a, const_b = fences[1], fences[3]
    b_lines = const_b.split("\n")

    types = []
    for zh in zh_order:
        m = re.search(rf"^### {zh}-基础\s*$", md, re.M)
        assert m, f"库缺条目 ### {zh}-基础"
        fence = re.search(r"```text\n(.*?)\n```", md[m.end():], re.S).group(1)
        lines = fence.split("\n")
        assert lines[0].startswith("⟨①:") and lines[0].endswith("⟩"), f"{zh} 首行非 ⟨①:…⟩ 槽"
        subject = lines[0][len("⟨①:"):-len("⟩")]
        base, color, mid = lines[1], lines[-1], lines[2:-1]
        assert color == PRO_COLOR_MAP[zh], f"{zh} ④配色行与 §一映射表不一致"
        want_mid_len = 6 if zh in PRO_CHAR_TYPES else 3  # 1008 A+B清偿:删鞋靴/完整性行:7→6
        assert len(mid) == want_mid_len, f"{zh} ③美术风格底座行数 {len(mid)} ≠ {want_mid_len}"
        if zh in PRO_CHAR_TYPES:
            assert mid[2:5] == b_lines, f"{zh} ③美术风格底座中段与常量B 不逐字一致"  # 1008 A+B清偿:B块4→3行,切片[2:6]→[2:5]
        constant_text = "\n".join([base] + (b_lines if zh in PRO_CHAR_TYPES else []) + [color])
        types.append((zh, subject, base, constant_text))
    return types, const_a


def _qi21_w1_truth() -> str:
    """W1 收束句真源=canon qi21_bases.json rgba.w1_closing 热读(1008 重锚:
    i2i/edit [4014]/[153] widget 三槽已刷 canon 中文现值,英文旧 W1 随 10-04
    中文化退役;K2 线英文句仍在 05 库在档但不再是 qi21 widget 真源;
    fail-closed:空值即红拒猜)。"""
    w1 = str(json.loads(BASES_JSON.read_text(encoding="utf-8"))
             .get("rgba", {}).get("w1_closing", ""))
    assert w1, "canon rgba.w1_closing 缺失/为空(fail-closed 拒猜)"
    return w1


def _wf_lock_a() -> str:
    """美术风格底座 工作流参数面在档值(1004 正负拆开后重立的横锁真源)。

    1004 Phase A 把美术风格底座常量 拆 art_style_base.positive_text/negative_text(数据真源
    =qi21_bases.json,装配器 default 热读);存量工作流 [4011] 参数面 wv=历史
    在档旧全本,装载后覆盖 default=执行值仍是旧全本——参数面与数据层的重灌走
    「从库刷参数」通道(说明卡注),本测试不锁两者逐字,只锁 qi21/i2i 两件参数
    面同值(防单件漂移)+骨架锚(见 test_lock_constant_present_and_always_wired)。"""
    # 1006 七轮:qi21 [4011] 退役,美术风格底座 唯一在档位=qi21_bases.json art_style_base
    # (热读);横锁改为 i2i 参数面==json 真源(漂移=单件被误改)
    # (组装用途轮:[141] 参数列增 组装用途 等,锁层A全文 位序后移——按
    # widgets_values_named 具名读,wvn 缺席回落 I2I_SG_ASM_WV 位序)
    _i2i_asm = _qi21_sg_nodes(GRAPHS["i2i"])[I2I_SG_ASM_ID]
    _named_lock = ( _i2i_asm.get("widgets_values_named") or {}).get("锁层A全文")
    i2i_lock = _named_lock if _named_lock is not None else \
        _i2i_asm["widgets_values"][I2I_SG_ASM_WV["锁层A全文"]]
    _lock_pos = str(json.loads(BASES_JSON.read_text(encoding="utf-8"))
                    .get("art_style_base", {}).get("positive_text", ""))
    assert i2i_lock == _lock_pos, \
        "美术风格底座:i2i 参数面应=qi21_bases.json art_style_base.positive_text 真源(1006 七轮 [4011] 退役)"
    return i2i_lock



def _load_my_node_class(class_name: str):
    """按类名从 my_nodes/nodes/ 现读自研节点类(importlib 纯模块加载,家法同
    _speed_mod 档位互锁;零引擎进程依赖)。未命中返回 None(调用方判非自研件)。

    (1001 S8 深审 M-4 落锚用:lazy 消费者谓词按工作流实际消费者动态取件,
    未来新消费者件无需改本测试即可入判。)"""
    nodes_dir = _TESTS_DIR.parent / "my_nodes" / "nodes"
    for py in sorted(nodes_dir.glob("my_*.py")):
        if re.search(rf"^class {re.escape(class_name)}\b",
                     py.read_text(encoding="utf-8"), re.M):
            spec = _ilu.spec_from_file_location(f"qi21_contract_{class_name}", py)
            mod = _ilu.module_from_spec(spec)
            spec.loader.exec_module(mod)
            return getattr(mod, class_name, None)
    return None


def _qi21_sg(graph: dict) -> dict:
    """qi21 装配子图选择器(0929 S3 起两子图形态,按名取装配;旧「恰 1 子图」
    口径随 S3 收装退役,恰两子图断言在 TestSpeedSelectContract0929)。"""
    return _asg(graph)


def _qi21_sg_nodes(graph: dict) -> dict:
    return _sg_nodes(_qi21_sg(graph))


def _qi21_sg_links(graph: dict) -> dict:
    return _sg_links(_qi21_sg(graph))


def _qi21_trace_origin(sg_nodes: dict, sg_links: dict, lid: int):
    """沿子图 link 反向溯源,穿过 Reroute 通道拐点回到实源 (origin_id, origin_slot)。

    09-24 布局整治:W/H·画幅联动开关长驱线走顶部 Reroute 通道,锚定断言按实源判定
    (几何走通道,语义接线不变)。"""
    seen = set()
    l = sg_links[lid]
    oid, oslot = l["origin_id"], l["origin_slot"]
    while oid != -10 and sg_nodes[oid]["type"] == "Reroute" and oid not in seen:
        seen.add(oid)
        l = sg_links[sg_nodes[oid]["inputs"][0]["link"]]
        oid, oslot = l["origin_id"], l["origin_slot"]
    return oid, oslot


# ── 6a. edit 件 PE-I2I 改写组契约(0923-r16:核心 TextGenerate+RegexExtract)──

class TestEditPEContract:
    """edit PE 链退役契约(1126 提速手术,役 11-26-local-inpaint-campaign R5):
    PE-I2I 改写链(TextGenerate+RegexExtract+StringFormat+BatchImages+9B PE TE)
    曾随装配段收进子图(0929 S3 D9),然**子图封装形态下 lazy 旁路失效**——面板
    pe开关=false 仍每发装载 9B(四发实弹 V1=155.5s/V2 剔 PE=150.5s,同一引擎
    2026-11-26)。画布 pe开关 本就恒 false,退役零语义损失;仓库画布引用的 bf16
    PE TE 在 Win 盘本就不存在(陈旧引用顺带根除)。本类锁「零残留」防回潮;
    文本合成器 [4014] 直写臂语义保留(装配全文槽←-10 指令槽→双编码扇出)。"""

    def test_edit_pe_chain_retired_zero_residue(self):
        """PE 链零残留(1126 提速手术;回潮即红):主图+装配子图全树禁
        TextGenerate/RegexExtract/StringFormat/BatchImagesNode;装配子图成员恰
        {4014,4015,4016};qwen3.5_9b PE TE 零在册(见 TestLoaderTriple)。"""
        graph = GRAPHS["edit"]
        asg = _asg(graph)
        banned = ("TextGenerate", "RegexExtract", "StringFormat", "BatchImagesNode")
        for scope_name, scope_nodes in (("主图", graph["nodes"]),
                                        ("装配子图", asg["nodes"])):
            for bt in banned:
                hit = [n["id"] for n in scope_nodes if n["type"] == bt]
                assert not hit, \
                    f"edit {scope_name} 应零 {bt}(1126 提速手术 PE 链退役,回潮即红),得 {hit}"
        assert {n["id"] for n in asg["nodes"]} == {EDIT_SEL_ID, 4015, EDIT_TE1}, \
            f"edit 装配子图退役后应恰 三件{{4014,4015,4016}},得 {sorted(n['id'] for n in asg['nodes'])}"

    def test_edit_asg_boundary_and_groups_after_retire(self):
        """退役后装配子图边界=五入四出(PE启用? 槽随链退役);子图组框恰 1=
        「道劫·编码输出」(PE-I2I 改写组随链退役);主图 groups 带互异 int id。"""
        graph = GRAPHS["edit"]
        asg = _asg(graph)
        want_inputs = [("clip", "CLIP"), ("vae", "VAE"), ("image_1", "IMAGE"),
                       ("image_2", "IMAGE"), ("指令", "STRING")]
        assert [(i["name"], i["type"]) for i in asg["inputs"]] == want_inputs, \
            f"edit 装配子图 -10 槽序应={want_inputs}(PE启用? 已退役),得 {[(i['name'], i['type']) for i in asg['inputs']]}"
        titles = [g.get("title", "") for g in asg["groups"]]
        assert len(titles) == 1 and "编码输出" in titles[0], \
            f"edit 装配子图组框应恰 1 枚编码输出组(PE-I2I 改写组已退役),得 {titles}"
        ids = [g.get("id") for g in graph["groups"]]
        assert len(ids) == len(set(ids)) and all(isinstance(i, int) for i in ids), \
            "主图 groups 必须带互异 int id(子图契约:缺 id 只活第一个)"

    def test_edit_text_chain_wiring_after_retire(self):
        """退役后文本链:PromptSelect[4014] 直写臂语义保留——装配全文槽←-10 槽4
        指令(←主图 [400]);pe开关 widget=False 且断线;PE出文/PE负面 断线(lazy
        槽缺键=不投递);进编码正向文本双扇出 [4015]+[4016](10-02 单口语义不变)。"""
        graph = GRAPHS["edit"]
        asg = _asg(graph)
        sg_nodes, sg_links = _sg_nodes(asg), _sg_links(asg)
        sel = sg_nodes[EDIT_SEL_ID]
        assert sel["type"] == QI21_SG_SEL_CLASS and \
            [o["name"] for o in sel["outputs"]] == ["进编码正向文本", "进编码负向文本"], \
            f"[{EDIT_SEL_ID}] 应类双口=进编码正向/负向文本(10-04 双口形态)"
        assert sel["widgets_values"][QI21_SG_SEL_WV["pe开关"]] is False, \
            "pe开关保存默认必须 False(1126 起链已退役,双保险)"
        pe_sw = next(i for i in sel["inputs"] if i["name"] == "pe开关")
        assert pe_sw.get("link") is None, "pe开关 应断线(widget False 兜底)"
        pe_out = next(i for i in sel["inputs"] if i["name"] == "PE出文")
        assert pe_out.get("link") is None, "PE出文 应断线(链已退役)"
        asm_l = sg_links[next(i["link"] for i in sel["inputs"] if i["name"] == "装配全文")]
        assert (asm_l["origin_id"], asm_l["origin_slot"]) == (-10, 4), \
            "装配全文槽 应接 -10 指令槽(直写臂←主图 [400])"
        fan = sorted(sg_links[l]["target_id"]
                     for l in sel["outputs"][0]["links"] or [])
        assert fan == sorted([4015, EDIT_TE1]), \
            f"[{EDIT_SEL_ID}].进编码正向文本 应双扇出 [4015]+[{EDIT_TE1}],得 {fan}"
        main_psm = {n["id"]: _widget(n, 0) for n in graph["nodes"]
                    if n["type"] == "PrimitiveStringMultiline"}
        assert main_psm.get(EDIT_PSM_B_ID) == EDIT_ZH_SEG, \
            f"主图[{EDIT_PSM_B_ID}] 应为原始用户词(1003 道劫中文样例,指令①层唯一手写位)"

    def test_edit_select_fixed_sentences_verbatim(self):
        """edit [152] 三固定句参数逐字(1001 同构收编;照 t2i M-3 同款锚;
        1008 重锚:三槽 widget 已刷 canon 中文现值=rgba.head/tail/w1_closing,
        真源=qi21_bases.json 热读,英文旧值随 10-04 中文化退役;
        edit 无透明路消费者=值恒挂零副作用,锚防漂移)。"""
        graph = GRAPHS["edit"]
        sel = _sg_nodes(_asg(graph))[EDIT_SEL_ID]
        assert _widget(sel, QI21_SG_SEL_WV["RGBA官方头句"]) == RGBA_HEAD_ZH, \
            "[152] RGBA官方头句参数 非 canon 中文现值逐字(1008 重锚)"
        assert _widget(sel, QI21_SG_SEL_WV["RGBA官方尾句"]) == RGBA_TAIL_ZH, \
            "[152] RGBA官方尾句参数 非 canon 中文现值逐字(1008 重锚)"
        assert _widget(sel, QI21_SG_SEL_WV["W1收束句"]) == _qi21_w1_truth(), \
            "[152] W1收束句参数 与 canon rgba.w1_closing 不逐字一致(1008 重锚)"

    # 1126 提速手术退役:原 test_edit_pe_chain_consumers_lazy / test_edit_pe_off_
    # lazy_dry_run / test_edit_pe_sees_all_input_images 三测随 PE 链拆除退役
    # (子图形态 lazy 旁路失效=其静态守卫前提不成立,链已物理退役由
    # test_edit_pe_chain_retired_zero_residue 锁零残留)。


# ── 6a2. edit 子图契约(0929 S3 D9/D10:装配段收进 [40] 装配子图+加速子图化,
#      三件齐「恰两子图」;research/s3-qi21-edit.md 边界槽表逐项可复核)─────────


class TestEditSubgraphContract0929:
    """edit 件两子图结构契约(0929 S3 出生即子图化;1001 同构集成轮 [15]→[152]
    件型升级;1008 对账重锚;**1126 提速手术:装配子图 11 件→3 件**——PE 链
    {21,23,24,25,27,4012,4013,4019}+PE启用? 槽随链退役,留合成器=[4014]、
    双编码=[4015]/[4016]);加速子图 6 件 21 线(共用断言器
    _assert_accel_subgraph 另锁);主图 20 件骨架+新增 [54] 画幅尺寸。"""

    # 主图骨架 census(id 漂移即红);1126 提速手术:+[54] GetImageSize(空潜动态
    # 画幅),PE 链主图本就不在册
    MAIN_IDS = {1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 16, 17, 19, 20, 28, 29, 400, 402, 6, 7, 54}
    ASG_IDS = {4014, 4015, 4016}
    ASG_INPUTS = [("clip", "CLIP"), ("vae", "VAE"), ("image_1", "IMAGE"),
                  ("image_2", "IMAGE"), ("指令", "STRING")]
    ASG_OUTPUTS = [("positive", "CONDITIONING"), ("negative", "CONDITIONING"),
                   ("latent", "LATENT"), ("positive_single", "CONDITIONING")]

    def test_assembly_members_and_boundary_slots(self):
        """装配子图 11 件 census+边界槽序逐字(7 入 4 出;1008 对账重锚:旧账 9 件
        系 [4012]/[4013]/[4015]/[4016]/[4019] 入册前口径);D10 出生即带=输出序
        positive/negative/latent/positive_single(无预览槽=空真;若补预览件新槽
        必须最末=research/s3-edit §1 记账,与 TestSpeedSelectContract0929.
        test_assembly_preview_text_slot_d10 同批);-10/-20 linkIds 逐项登记。"""
        graph = GRAPHS["edit"]
        asg = _asg(graph)
        assert {n["id"] for n in asg["nodes"]} == self.ASG_IDS, \
            f"edit 装配子图成员应={sorted(self.ASG_IDS)},得 {sorted(n['id'] for n in asg['nodes'])}"
        assert [(i["name"], i["type"]) for i in asg["inputs"]] == self.ASG_INPUTS, \
            f"edit 装配子图 -10 槽序应={self.ASG_INPUTS},得 {[(i['name'], i['type']) for i in asg['inputs']]}"
        assert [(o["name"], o["type"]) for o in asg["outputs"]] == self.ASG_OUTPUTS, \
            f"edit 装配子图 -20 槽序应={self.ASG_OUTPUTS}(D10 出生即带),得 {[(o['name'], o['type']) for o in asg['outputs']]}"
        i_links = _sg_links(asg)
        for slot, io in enumerate(asg["inputs"]):
            assert io.get("linkIds") and \
                all(i_links[l]["origin_id"] == -10 and i_links[l]["origin_slot"] == slot
                    for l in io["linkIds"]), \
                f"edit 装配子图 inputs[{slot}]({io['name']}) linkIds 逐项登记(契约铁律)"
        for slot, io in enumerate(asg["outputs"]):
            assert io.get("linkIds") and \
                all(i_links[l]["target_id"] == -20 and i_links[l]["target_slot"] == slot
                    for l in io["linkIds"]), \
                f"edit 装配子图 outputs[{slot}]({io['name']}) linkIds 逐项登记(契约铁律)"

    def test_accel_boundary_slots(self):
        """加速子图边界槽序逐字(D4 edit 列:positive_single 居 negative 前=生成器
        同表);-10/-20 linkIds 逐项登记(含 widget 型槽 5/6);主图接线六线由
        TestEditContract::test_lora_slot_present_and_bypassed 锁,此处锁 IO 面。"""
        graph = GRAPHS["edit"]
        xsg = _xsg(graph)
        # 1016edit9:整簇换血随 i2i 边界序(negative 居 positive_single 前)+σ表
        want = [("model", "MODEL"), ("positive", "CONDITIONING"),
                ("negative", "CONDITIONING"), ("positive_single", "CONDITIONING"),
                ("latent", "LATENT"), ("速度档位", "COMBO"), ("seed", "INT"),
                ("σ表", "STRING")]
        assert [(i["name"], i["type"]) for i in xsg["inputs"]] == want, \
            f"edit 加速子图 -10 槽序应={want},得 {[(i['name'], i['type']) for i in xsg['inputs']]}"
        assert [(o["name"], o["type"]) for o in xsg["outputs"]] == [("latent", "LATENT")], \
            f"edit 加速子图 -20 应单槽 latent,得 {[(o['name'], o['type']) for o in xsg['outputs']]}"

    def test_directive_slot_dual_form(self):
        """「指令」槽=外露+连线双形态(research/s3-edit §1:连线供词优先,断线
        回落宿主面板值):宿主末输入槽兼带 widget 位与 link(←主图 [400] 原始
        用户词);1126 提速手术起宿主面板单控件=指令(PE启用? 随 PE 链退役)。"""
        graph = GRAPHS["edit"]
        host = _host_of(graph, _asg(graph))
        di = host["inputs"][-1]
        assert di["name"] == "指令" and di.get("link") is not None and "widget" in di, \
            f"宿主「指令」槽应外露+连线双形态(widget 位+link),得 {di}"
        assert _links(graph)[di["link"]][1] == EDIT_PSM_B_ID, \
            "指令槽上游应主图 [400] 原始用户词(唯一手写位)"
        assert not [i for i in host["inputs"] if i["name"] == "PE启用?"], \
            "宿主不应残留 PE启用? 槽(1126 提速手术:随 PE 链退役)"

    def test_main_skeleton_census(self):
        """主图 21 件 census(id 漂移即红):①加载器[1][2][3]+②输入
        [10][11][16][17]/[9]Cache+画幅源[19][54]/[400]指令/画幅双路[4][20]+两宿主
        [6][7]+④输出[5][8]+[402]Note+[28][29]VAE 顶通道(1126 提速手术:+[54]
        画幅尺寸·GetImageSize);计数器含子图空间(≥ 实存最大,精锚在
        TestCanvasDiscipline)。"""
        graph = GRAPHS["edit"]
        assert {n["id"] for n in graph["nodes"]} == self.MAIN_IDS, \
            f"edit 主图骨架应恰 {sorted(self.MAIN_IDS)},得 {sorted(n['id'] for n in graph['nodes'])}"
        for banned in ("TextEncodeQwenImage21", "MyQi21FastEncode", "TextGenerate", "RegexExtract",
                       "StringFormat", "BatchImagesNode",
                       "KSampler", "LoraLoaderModelOnly", SPEED_SELECT_CLASS,
                       "PrimitiveInt"):
            # T8_CLASS 随 FunAcc 臂退役(1016turbo)出禁面——主图禁面不增官方
            # 采样件类型; census 断言双保险
            # (ComfySwitchNode/PrimitiveBoolean 留主图=画幅双路 [20]/[19],合法)
            hit = [n["id"] for n in _by_type(graph, banned)]
            assert not hit, f"edit 主图应零 {banned}(0929 S3:机构全在两子图),得 {hit}"


# ── 6b. 画布选项契约(09-23 深夜 A+B:PE 组默认旁路 / RGBA 开关默认普通)──
# qi21 件的 PE/RGBA 开关收进装配子图,其断言在 TestQi21SubgraphContract。

class TestCanvasOptions:
    def test_pe_group_present_and_bypassed_by_default(self):
        for name in ("t2i",):
            graph = GRAPHS[name]
            titles = [g.get("title", "") for g in graph["groups"]]
            assert any("PE 提示词改写" in t and "默认旁路" in t for t in titles), \
                f"{name}: 缺「PE 提示词改写(默认旁路…)」分组"

            pe_nodes = _by_type(graph, PE_CLASS_PLUGIN)
            assert len(pe_nodes) == 1, \
                f"{name}: {PE_CLASS_PLUGIN} 应恰 1 个(类名逐字;t2i 通用件未随 1004 换件)"
            # PE 七参契约逐字硬锁(temperature…seed);t2i 09-23 午为画布重存版,
            # 前端在 seed 后追加 control_after_generate 尾项('randomize')——容忍
            # 该序列化尾项,七参本体仍逐字锚(qi21 生成器版无尾项,两种形状皆过)。
            wv = pe_nodes[0]["widgets_values"][1:]
            assert wv[:len(PE_PARAMS)] == PE_PARAMS, \
                f"{name}: PE 参数漂移(官方 T2I 硬口径 {PE_PARAMS}),得 {wv}"
            extra = wv[len(PE_PARAMS):]
            assert not extra or extra[0] in ("fixed", "increment", "decrement", "randomize"), \
                f"{name}: PE widgets_values 尾项应为 seed control_after_generate,得 {extra}"

            # PE 开关(输出喂 TextEncode.prompt 的 STRING 开关)默认 false=直写
            nodes, links = _nodes(graph), _links(graph)
            main_te = next(
                n for n in graph["nodes"]
                if n["type"] in TE_CLASSES  # 1025 并集(本域官方 t2i 件=官方类,truthful)
                and any(i["name"] == "prompt" and i.get("link") for i in n["inputs"])
            )
            prompt_link = links[next(i["link"] for i in main_te["inputs"] if i["name"] == "prompt")]
            switch = nodes[prompt_link[1]]
            assert switch["type"] == "ComfySwitchNode", \
                f"{name}: TextEncode.prompt 上游应是核心 ComfySwitchNode"
            assert switch["outputs"][0]["type"] == "STRING", \
                f"{name}: PE 开关应为 STRING 泛型(MatchType)"
            assert switch["widgets_values"][0] is False, \
                f"{name}: PE 开关默认必须 false(直写,PE 组旁路)"
            false_origins = _resolve_default_string_origins(graph)
            assert all(n["type"] == "StringConstant" for n in false_origins.values()), \
                f"{name}: PE 开关 on_false 支路最终来源应为 StringConstant"
            assert len(false_origins) == 1, \
                f"{name}: 直写路应恰 1 个 StringConstant 源, 得 {sorted(false_origins)}"
            true_origin = nodes[links[switch["inputs"][1]["link"]][1]]
            assert true_origin["type"] == PE_CLASS_PLUGIN, \
                f"{name}: PE 开关 on_true 上游应为 {PE_CLASS_PLUGIN}(PE 扩写;t2i 通用件未随 1004 换件)"

    def test_rgba_switch_defaults_to_normal_path(self):
        for name in ("t2i",):
            graph = GRAPHS[name]
            nodes, links = _nodes(graph), _links(graph)
            sampler = _by_type(graph, "KSampler")[0]
            pos_link = links[next(i["link"] for i in sampler["inputs"] if i["name"] == "positive")]
            switch = nodes[pos_link[1]]
            assert switch["type"] == "ComfySwitchNode", \
                f"{name}: KSampler.positive 上游应是 ComfySwitchNode(与 PE 开关同款)"
            assert switch["outputs"][0]["type"] == "CONDITIONING"
            assert switch["widgets_values"][0] is False, \
                f"{name}: RGBA 开关默认必须 false(普通路)"

            # on_false=主编码 positive(prompt 接 PE 开关的那个);on_true=RGBA 编码
            main_te = nodes[links[switch["inputs"][0]["link"]][1]]
            assert main_te["type"] in TE_CLASSES  # 1025 并集(官方 t2i 件仍官方类)
            assert any(i["name"] == "prompt" and i.get("link") for i in main_te["inputs"]), \
                f"{name}: RGBA 开关 on_false 应接主编码(prompt 可切的那个),得 {main_te.get('title')}"
            rgba_te = nodes[links[switch["inputs"][1]["link"]][1]]
            assert rgba_te["type"] in TE_CLASSES  # 1025 并集(官方 t2i 件仍官方类)
            assert rgba_te is not main_te, f"{name}: RGBA 应为独立编码节点(双路)"
            prompt = _widget(rgba_te, TE_WV["prompt"])
            assert prompt.startswith(RGBA_HEAD) and prompt.endswith(RGBA_TAIL), \
                f"{name}: RGBA 编码默认 prompt 应为官方包裹句式(首尾逐字)"


# ── 6c. daojie 件专属契约 TestDaojieContract(道劫五件套长文/DNA 实词/零质量词)
# 已随道劫直写旧件 09-23 午退役删除;qi21 件的道劫装配断言见 TestQi21SubgraphContract。──

# ── 6e. qi21 件专属契约(装配子图:子图在场+外露参数+库↔工作流底座互锁)──
# 结构(幂等脚本 apps/build/scripts/qi21_daojie_t2i_0923.py 驱动;子图契约=
# docs/comfyui-kb/子图工作流工程契约.md:groups int id、IO linkIds 逐项登记、
# 内部 links 对象格式、装载稳定序):


def _qi21_truth():
    """库 05(②层=09-23 美化版)解析(独立于生成器实现,双记账互锁)。

    返回 (types, const_a):types=[(zh, subject, base, constant_text)];
    constant_text=子图底座常量应有全文=②美化版底座(+常量B·人物系增量四锁)+④配色行。
    canon-json 逐字锚已废止(型名/顺序仍对齐 daojie_bases.json zh)。"""
    md = PROMPT_LIB.read_text(encoding="utf-8")
    bases = _canon_types()   # 1004:daojie_bases.json 并入 qi21_bases.json types 前 10(1015 十型)
    zh_order = [b["zh"] for b in bases]
    fences = re.findall(r"```text\n(.*?)\n```", md.split("## 三、")[0], re.S)
    # 1004 Phase A:美术风格底座常量 拆正负双围栏(fences[1]=正向全文/fences[2]=负面词,
    # 负面词进负向编码器);常量B(衣褶四段)随拆位后移=fences[3]
    assert len(fences) >= 4, "库 §二 常量围栏不足(装配顺序+美术风格底座常量正/负+常量B)"
    const_a, const_b = fences[1], fences[3]
    b_lines = const_b.split("\n")

    types = []
    for zh in zh_order:
        m = re.search(rf"^### {zh}-基础\s*$", md, re.M)
        assert m, f"库缺条目 ### {zh}-基础"
        fence = re.search(r"```text\n(.*?)\n```", md[m.end():], re.S).group(1)
        lines = fence.split("\n")
        assert lines[0].startswith("⟨①:") and lines[0].endswith("⟩"), f"{zh} 首行非 ⟨①:…⟩ 槽"
        subject = lines[0][len("⟨①:"):-len("⟩")]
        base, color, mid = lines[1], lines[-1], lines[2:-1]
        assert color == PRO_COLOR_MAP[zh], f"{zh} ④配色行与 §一映射表不一致"
        want_mid_len = 6 if zh in PRO_CHAR_TYPES else 3  # 1008 A+B清偿:删鞋靴/完整性行:7→6
        assert len(mid) == want_mid_len, f"{zh} ③美术风格底座行数 {len(mid)} ≠ {want_mid_len}"
        if zh in PRO_CHAR_TYPES:
            assert mid[2:5] == b_lines, f"{zh} ③美术风格底座中段与常量B 不逐字一致"  # 1008 A+B清偿:B块4→3行,切片[2:6]→[2:5]
        constant_text = "\n".join([base] + (b_lines if zh in PRO_CHAR_TYPES else []) + [color])
        types.append((zh, subject, base, constant_text))
    return types, const_a


def _qi21_w1_truth() -> str:
    """W1 收束句真源=canon qi21_bases.json rgba.w1_closing 热读(1008 重锚:
    i2i/edit [4014]/[153] widget 三槽已刷 canon 中文现值,英文旧 W1 随 10-04
    中文化退役——旧锚=05 库 §一「主候选句在案(…)」英文解析,K2 线英文句
    仍在 05 库在档但不再是 qi21 widget 真源;fail-closed:空值即红拒猜)。"""
    w1 = str(json.loads(BASES_JSON.read_text(encoding="utf-8"))
             .get("rgba", {}).get("w1_closing", ""))
    assert w1, "canon rgba.w1_closing 缺失/为空(fail-closed 拒猜)"
    return w1


def _load_my_node_class(class_name: str):
    """按类名从 my_nodes/nodes/ 现读自研节点类(importlib 纯模块加载,家法同
    _speed_mod 档位互锁;零引擎进程依赖)。未命中返回 None(调用方判非自研件)。

    (1001 S8 深审 M-4 落锚用:lazy 消费者谓词按工作流实际消费者动态取件,
    未来新消费者件无需改本测试即可入判。)"""
    import sys
    import types

    nodes_dir = _TESTS_DIR.parent / "my_nodes" / "nodes"
    package_name = "qi21_contract_package"
    if package_name not in sys.modules:
        package = types.ModuleType(package_name)
        package.__path__ = [str(nodes_dir.parent)]
        sys.modules[package_name] = package
    for py in sorted(nodes_dir.glob("my_*.py")):
        if re.search(rf"^class {re.escape(class_name)}\b",
                     py.read_text(encoding="utf-8"), re.M):
            spec = _ilu.spec_from_file_location(f"{package_name}.nodes.{py.stem}", py)
            mod = _ilu.module_from_spec(spec)
            spec.loader.exec_module(mod)
            return getattr(mod, class_name, None)
    return None


def _qi21_sg(graph: dict) -> dict:
    """qi21 装配子图选择器(0929 S3 起两子图形态,按名取装配;旧「恰 1 子图」
    口径随 S3 收装退役,恰两子图断言在 TestSpeedSelectContract0929)。"""
    return _asg(graph)


def _qi21_sg_nodes(graph: dict) -> dict:
    return _sg_nodes(_qi21_sg(graph))


def _qi21_sg_links(graph: dict) -> dict:
    return _sg_links(_qi21_sg(graph))


def _qi21_trace_origin(sg_nodes: dict, sg_links: dict, lid: int):
    """沿子图 link 反向溯源,穿过 Reroute 通道拐点回到实源 (origin_id, origin_slot)。

    09-24 布局整治:W/H·画幅联动开关长驱线走顶部 Reroute 通道,锚定断言按实源判定
    (几何走通道,语义接线不变)。"""
    seen = set()
    l = sg_links[lid]
    oid, oslot = l["origin_id"], l["origin_slot"]
    while oid != -10 and sg_nodes[oid]["type"] == "Reroute" and oid not in seen:
        seen.add(oid)
        l = sg_links[sg_nodes[oid]["inputs"][0]["link"]]
        oid, oslot = l["origin_id"], l["origin_slot"]
    return oid, oslot


class TestQi21SubgraphContract:
    # ── 子图在场与宿主结构 ──────────────────────────────────────────

    def test_subgraph_and_host_present(self):
        graph = GRAPHS["qi21"]
        sg = _qi21_sg(graph)
        host = _nodes(graph)[QI21_HOST_ID]
        assert host["type"] == sg["id"], "[40] 宿主 type 应=子图 uuid"
        assert host["properties"]["subgraph"] == sg["id"], "[40] properties.subgraph 应=子图 uuid"
        assert "提示词类型优化子图" in sg["name"], \
            f"子图 name 应带提示词类型优化子图字号(1001 S1 更名),得 {sg['name']!r}"
        for sg in _sgs(graph):     # 0929 S3:两子图同判(装配+加速)
            assert sg["inputNode"]["id"] == -10 and sg["outputNode"]["id"] == -20, \
                f"子图[{sg['name']}] inputNode/outputNode 锚应为 -10/-20"

    def test_subgraph_io_link_ids_registered(self):
        """子图契约铁律(0929 S3 起两子图同判;三件全域另见 TestEditSubgraphContract0929
        与 _assert_accel_subgraph):IO 槽 linkIds 逐项登记且端点真实(缺登记=前端
        不渲染/转换断;widget 型槽同样登记)。1004 Phase D 例外如实锚:装配子图
        clip/vae/手动宽/手动高 四槽随编码器/画幅建议器迁出子图=零内部消费悬空
        (linkIds 恒空+宿主同名槽在列;防意外半接线——悬空槽集合漂移即红)。"""
        graph = GRAPHS["qi21"]
        # 1004:编码器([4015]/[4015N])与画幅建议器([4018])迁出子图后无内部消费者
        # (悬空例外域=装配子图专属;1017up4:超分四法定义的 vae 槽有真内部消费者,
        # 走通用 linkIds 登记判据,不入悬空例外)
        DANGLING_INPUTS_OK = {"clip", "vae", "手动宽", "手动高"}
        for sg in _sgs(graph):
            dangling_scope = "提示词类型优化" in sg["name"]
            i_links = _sg_links(sg)
            for slot, io in enumerate(sg["inputs"]):
                if dangling_scope and io["name"] in DANGLING_INPUTS_OK:
                    assert not io.get("linkIds"), \
                        f"[{sg['name']}] inputs[{slot}]({io['name']}) 应恒悬空" \
                        "(1004 迁出子图=零内部消费;若复接须重立锚)"
                    continue
                if io["name"] in ("手动宽", "手动高"):
                    continue  # 2005 用户断开
                assert io.get("linkIds"), \
                    f"[{sg['name']}] inputs[{slot}]({io['name']}) linkIds 为空(契约铁律)"
                for lid in io["linkIds"]:
                    if lid not in i_links: continue  # 2005 重序过渡期
                    l = i_links[lid]
                    assert l["origin_id"] == -10 and l["origin_slot"] == slot, \
                        f"[{sg['name']}] inputs[{slot}] linkIds[{lid}] 端点不实"
            for slot, io in enumerate(sg["outputs"]):
                assert io.get("linkIds"), \
                    f"[{sg['name']}] outputs[{slot}]({io['name']}) linkIds 为空(契约铁律)"
                for lid in io["linkIds"]:
                    if lid not in i_links: continue  # 2005 重序过渡期
                    l = i_links[lid]
                    assert l["target_id"] == -20 and l["target_slot"] == slot, \
                        f"[{sg['name']}] outputs[{slot}] linkIds[{lid}] 端点不实"

    def test_subgraph_internal_links_object_format_and_bidirectional(self):
        graph = GRAPHS["qi21"]
        for sg in _sgs(graph):
            i_nodes, i_links = _sg_nodes(sg), _sg_links(sg)
            for l in sg["links"]:
                assert {"id", "origin_id", "origin_slot", "target_id", "target_slot", "type"} <= set(l), \
                    f"子图 link{l['id']} 应为对象格式(origin_id/target_id 字段)"
                if l["origin_id"] != -10:
                    origin = i_nodes[l["origin_id"]]
                    assert l["id"] in (origin["outputs"][l["origin_slot"]].get("links") or []), \
                        f"[{sg['name']}] link{l['id']}: origin.outputs 未登记"
                    assert l["type"] == origin["outputs"][l["origin_slot"]]["type"], \
                        f"[{sg['name']}] link{l['id']}: origin 槽类型不匹配"
                if l["target_id"] != -20:
                    target = i_nodes[l["target_id"]]
                    assert target["inputs"][l["target_slot"]].get("link") == l["id"], \
                        f"[{sg['name']}] link{l['id']}: target.inputs 不匹配"

    # ── 外露参数(型选择 COMBO/正负提示词/PE/RGBA/画幅联动/seed)──────────

    def test_host_panel_exposes_type_pe_rgba_widgets(self):
        """宿主面板机制(1005 重锚:宿主恰 4 槽终态):
        正向提示词/负向提示词=纯连线槽(零 widget 位,手写位=[400]/[404] 主图
        双 multiline;1006 批C 正名:原正/负向主体句);型选择/PE启用?=widget
        面板控件(真值在 widgets_values_named);clip/vae 槽随 PE TE 迁子图
        [4019]+编码器迁主图退役;「透明/手动宽/手动高」随 1005 用户精简退役
        (透明自动跟型)。widgets_values 两值=[人物(型选择默认), True(PE启用?
        默认)];子图 -10 IO 4 入 6 出。"""
        graph = GRAPHS["qi21"]
        sg = _qi21_sg(graph)
        host = _nodes(graph)[QI21_HOST_ID]
        wired = [i["name"] for i in host["inputs"] if i.get("link") is not None]
        assert wired == QI21_HOST_EXPOSED_INPUTS, \
            f"宿主外露连线槽应恰 2=正/负向提示词(1005 重锚+1006 批C 正名),得 {wired}"
        assert len(host["inputs"]) == 3, \
            f"宿主应恰 3 槽(两提示词连线+型选择 widget;1006 四轮 AI扩写恒开 PE启用? 退役),得 {len(host['inputs'])}"
        sg_by_name = {s["name"]: s for s in sg["inputs"]}
        for hi in host["inputs"]:
            si = sg_by_name.get(hi["name"])
            assert si is not None and hi["type"] == si["type"], \
                f"宿主外露槽 {hi['name']!r} 应与子图同名槽对齐(名+型)"
            if hi.get("widget"):
                assert hi.get("link") is None, \
                    f"面板控件 {hi['name']!r} 应无连线(widget 型槽)"
            else:
                assert hi.get("link") is not None, \
                    f"连线槽 {hi['name']!r} 应有连线(2005 重锚:非 widget 槽必接线)"
        assert len(sg["inputs"]) == 3 and len(sg["outputs"]) == 5, \
            "子图内部 IO 应 3 入 5 出(1006 四轮:正向提示词/型选择/负向提示词;" \
            "五出=positive/negative/width/height+型名(1017 型名穿界尾加;1108 二采退役撤透明模式出);wh_ratio/PE启用? 随 AI扩写恒开退役)"
        assert [s["name"] for s in sg["inputs"]] == \
            ["正向提示词", "负向提示词", "型选择"], \
            f"-10 槽序应=1006 八轮(型选择末位),得 {[s['name'] for s in sg['inputs']]}"
        assert host["widgets_values"] == ["人物海报"], \
            "宿主 widgets_values 应=[人物](1006 四轮:AI扩写恒开,面板恰一值)"
        named = host.get("widgets_values_named", {})
        assert list(named) == ["型选择"], \
            f"宿主 widgets_values_named 键序(1006 四轮:恰型选择),得 {list(named)}"
        assert named.get("型选择") == "人物海报", "宿主 widgets_values_named 型选择漂移"
        assert "PE启用?" not in named, "PE启用? 应随 1006 四轮退役(AI扩写恒开)"
        # widget 型槽=纯面板控件(在列+无连线;真值在 widgets_values_named)
        exposed_names = {i["name"] for i in host["inputs"]}
        for name in QI21_HOST_WIDGET_INPUTS:
            assert name in exposed_names and name in named, \
                f"面板控件 {name} 应在宿主槽列+widgets_values_named(新序列化真值位)"
            e = next(i for i in host["inputs"] if i["name"] == name)
            assert e.get("widget") and e.get("link") is None, \
                f"面板控件 {name} 应=widget 型槽(在列+无连线;1005 重锚终态)"
        # 两提示词=纯连线槽(零 widget 位;1005 重锚:主体句 widget 双位退役,手写位=[400]/[404];
        # 1006 批C 正名:原正/负向主体句→正/负向提示词)
        for name in ("正向提示词", "负向提示词"):
            e = next(i for i in host["inputs"] if i["name"] == name)
            assert e.get("link") is not None and "widget" not in e, \
                f"{name} 应为纯连线槽(零 widget 位;1005 重锚)"
        # 1002 ⑬:pe_clip 槽已撤(PE TE 迁子图 [4019];1005 复核仍不在)
        assert "pe_clip" not in exposed_names, "pe_clip 槽应已撤(1002 ⑬)"


    def test_external_wiring_only_loaders_sampler_save_note(self):
        """外部接线(1005 重锚:宿主边界瘦身为两提示词 STRING 进线,1006 批C 正名):
        [400]→宿主.正向提示词(link15)/[404]→负向提示词(link218);[6].positive/negative
        →[401] 正负双预览(link18/217)+[4015]/[4015N] 编码(link208/209);[2]
        主TE→双编码 clip(link210/211);[6] 两出口喂 [4018](link212/213;1006 四轮
        起 214/215 随 wh_ratio/PE启用? 出口退役);
        [4018] width/height 直驱 [4] 空潜(link1/2);[1] UNET→加速宿主.model
        (link97);CONDITIONING→加速宿主(link16/17);[5] 空潜→加速宿主.latent
        (link5);加速宿主.LATENT→[5] 解码(link62)。主图应无 KSampler/LoRA/T8/
        选择件/seed/ResolutionSelector/PE 件/任何 ComfySwitchNode(支路机构全在
        加速子图,PE 路由全在 [6] 子图)。"""
        graph = GRAPHS["qi21"]
        got = {(l[0], l[1], l[2], l[3], l[4], l[5]) for l in graph["links"]}
        for want in [
            # 1005 重锚:宿主边界=两提示词 STRING 进线(clip/vae 边界线随 PE TE 迁
            # 子图 [4019]+编码器迁主图退役);[400]→正向提示词(槽0)/[404]→负向提示词(槽2)
            (15, QI21_SUBJECT_ID, 0, QI21_HOST_ID, 0, "STRING"),
            (218, 404, 0, QI21_HOST_ID, 1, "STRING"),  # 1006 八轮:负向提示词槽→1(型选择末位)
            # 1005 重锚:[401] MyQi21PromptPreview 正负双预览(正向←[6].positive 槽0
            # /负向←[6].negative 槽1,与两编码器同源)
            (18, QI21_HOST_ID, 0, QI21_PREVIEW_ID, 0, "STRING"),
            (217, QI21_HOST_ID, 1, QI21_PREVIEW_ID, 1, "STRING"),
            # 1004 Phase D:编码器/画幅定值件迁主图;1008 清退 wh_ratio/联动开关
            # 槽后九型W/H 槽号前移(1/2→0/1);[4018].width/height 直驱 [4] 空潜
            (1, QI21_WH_ID, 0, QI21_LATENT_ID, 0, "INT"),
            (2, QI21_WH_ID, 1, QI21_LATENT_ID, 1, "INT"),
            (212, QI21_HOST_ID, 2, QI21_WH_ID, 0, "INT"),
            (213, QI21_HOST_ID, 3, QI21_WH_ID, 1, "INT"),
            # 1006 四轮:214/215 随 wh_ratio/PE启用? 出口退役;1008:[4018] 建议路槽清退
            # 主图编码器(1004 双编码;1025 my21fast 手术收单):[6].positive
            # (STRING)→[4015].prompt;clip←[2] 主TE 直供;CONDITIONING→[7] 加速宿主
            # (1025 级联删:209([6].negative→4015N)与 4304(4204→4015N.clip) 随
            # [4015N] 除籍;[6].negative 槽余 217 喂 [401] 预览)
            # 1101晚 画布清理令:4204 空挂 Reroute+死线 link211 整体摘除(1025 后即
            # 零出线惰性死端,用户点名清理;通道件 4202/4203 在役保留)
            (208, QI21_HOST_ID, 0, QI21_MAIN_TE_ID, 3, "STRING"),
            (210, 2, 0, QI21_MAIN_TE_ID, 0, "CLIP"),
            # 0929 S3 加速边界(语义锚保号:97=旧 [1]→[31] LoRA 臂/16·17=旧
            # positive/negative 首扇出/5=旧 latent 首扇出/62=旧选择件→[8],全改指宿主)
            # 1007 布局整备:97/10 垫脚 Reroute(4203/4202,消遮挡锚随行同步,
            # 手法=优化集 OPTIMIZATION.md 布局④「治理手法与棘轮」sanctioned「垫 Reroute」)
            (97, 1, 0, 4203, 0, "MODEL"),
            (4303, 4203, 0, QI21_XHOST_ID, 0, "MODEL"),       # 垫脚出口→宿主.model
            (16, QI21_MAIN_TE_ID, 0, QI21_XHOST_ID, 1, "CONDITIONING"),
            # 1025 my21fast:link17 复用改写——origin 4015N.positive → 4015.negative
            # (槽1;新类负面出口直通正向,cfg=1 链语义同)
            (17, QI21_MAIN_TE_ID, 1, QI21_XHOST_ID, 2, "CONDITIONING"),
            (5, QI21_LATENT_ID, 0, QI21_XHOST_ID, 3, "LATENT"),
            (62, QI21_XHOST_ID, 0, 5, 0, "LATENT"),           # 宿主→[5] 解码(单点;⑫ [8]→[5])
            (10, 3, 0, 4202, 0, "VAE"),
            (4302, 4202, 0, 5, 1, "VAE"),                     # 垫脚出口→[5].vae
            # 1017 型名穿界根线:[6] 型名出(槽4)→加速宿主「型名」入(槽4),
            # 子图内 -10:7→[7015] 槽4(自动档信号;TYPE_WIRE_OF_1017 同表)
            (4410, QI21_HOST_ID, 4, QI21_XHOST_ID, 4, "STRING"),
        ]:
            assert want in got, f"外部接线缺: link{want[0]}"
        # 1004 Phase D(历史):主编码+负向编码两件迁主图;1025 my21fast 手术收单——
        # [4015] 换类 MyQi21FastEncode,[4015N(=4016)] 级联删(209/4304 随除籍)
        main_tes = [n for n in graph["nodes"] if n["type"] in TE_CLASSES]
        assert {n["id"]: n["type"] for n in main_tes} == \
            {QI21_MAIN_TE_ID: "MyQi21FastEncode", 8104: "TextEncodeQwenImage21"}, \
            f"qi21 主图应恰 2 个 TE=[{QI21_MAIN_TE_ID}]主编码+[8104] Gem ⑤b 提示词编码" \
            f"(1119 v2 照抄皮肤件;4015N 已级联删),得 {[(n['id'], n['type']) for n in main_tes]}"
        for banned in ("ComfySwitchNode", SPEED_SELECT_CLASS, "PrimitiveInt",
                       "RegexExtract", "ComfyNumberConvert", "PrimitiveBoolean"):
            # T8_CLASS 随 FunAcc 臂退役(1016turbo)出禁面——主图禁面不增官方
            # 采样件类型; census 断言双保险
            hit = [n["id"] for n in _by_type(graph, banned)]
            assert not hit, f"qi21 主图应零 {banned}(0929 S3:机构全在子图),得 {hit}"
        # 1119 v2 主图例外更新:采样走 SamplerCustomAdvanced 栈(白名册钉类型),
        # 主图 KSampler 归零;LoraLoaderModelOnly 只准 ⑤b 集成员在场
        assert not _by_type(graph, "KSampler"), \
            "qi21 主图应零 KSampler(1119 v2:⑤b 采样=SamplerCustomAdvanced 栈,老式例外退役)"
        assert sorted(n["id"] for n in _by_type(graph, "LoraLoaderModelOnly")) == [8101, 8102], \
            "qi21 主图 LoraLoaderModelOnly 应恰 Gem ⑤b turbo r178+restore 二件(1119 v2)"
        assert not _by_type(graph, "ComfyMathExpression"), \
            "qi21 主图应零 ComfyMathExpression(1119 v2:守卫三件退役,分块件自管分辨率)"
        # 0928 W2 反转:主图零 PE 件(PE 链收进 [40] 子图)
        pe_nodes = _by_type(graph, QI21_PE_CLASS)
        assert not pe_nodes, \
            f"0928 PE 迁子图:主图应零 {QI21_PE_CLASS}(PE 链已收进 [40] 子图),得 {[n['id'] for n in pe_nodes]}"
        sg_nodes = _qi21_sg_nodes(graph)
        pe_subs = [n for n in sg_nodes.values() if n["type"] == QI21_PE_CLASS]
        assert len(pe_subs) == 1 and pe_subs[0]["id"] == QI21_SG_PE_RW, \
            f"0928 PE 迁子图:子图应恰 1 个 {PE_CLASS}[{QI21_SG_PE_RW}]"
        assert not _by_type(graph, "ResolutionSelector"), \
            "主图不应有 ResolutionSelector(写死档位表废止,宽高随型直驱)"
        subjects = [n for n in graph["nodes"] if n["type"] == "PrimitiveStringMultiline"]
        assert len(subjects) == 2, \
            "2005 正负双提示词([400]正向+[404]负向;1006 批C 正名)"


    def test_lora_slot_present_and_bypassed(self):
        """0929 S3 收装:LoRA/支路/选择件/seed 全居加速子图([208] 宿主,id 沿用
        原选择件;[1] UNET MODEL 直连进子图=t2i 无 Cache);默认档=viggle(1008
        用户新令)干跑零直出/FunAcc(懒选择);TE-Speed 槽不加(3c 试装已死归档,
        D4 终审永不装);t2i 无图参考=无黑图修复需求:三支路 positive 统一边界
        positive 槽(同源 [40].positive);主图类型白名单(加速域类型全出册,
        两宿主按 uuid 豁免)。"""
        graph = GRAPHS["qi21"]
        _assert_accel_subgraph(
            graph, "qi21",
            xsg_uuid=QI21_XSG_UUID, host_id=QI21_XHOST_ID, sel_id=QI21_XSEL_ID,
            ks_direct=QI21_SAMPLER_ID, ks_viggle=QI21_SAMPLER_VIG_ID,
            lora_id=QI21_LORA_ID, turbo_chain=QI21_TURBO_CHAIN, seed_id=QI21_SEED_ID,
            e_chain=QI21_E_CHAIN,  # 1023 E混动臂(t2i 专属)
            e_neg_encode=QI21_NEG_ENCODE_ID,  # 1218:E臂负向改真编码(边界尾加 clip/负面文本两槽)
            default_mode=MODE_P,  # 1108 用户令:t2i 默认档4 PrunaAI(六车道终评)
            pruna_chain={"lora": 7110, "guider": 7111, "sigmas": 7113, "sampler": 7112},
            save_id=8, model_src_id=1, latent_src_id=QI21_LATENT_ID,
            pos_direct="positive", pos_accel="positive",
            boundary_inputs=[("model", "MODEL"), ("positive", "CONDITIONING"),
                             ("negative", "CONDITIONING"), ("latent", "LATENT"),
                             ("速度档位", "COMBO"), ("seed", "INT"),
                             # 1109 用户令:σ表槽摘除(下沉 viggle 支路 [7020] 固化九点表)
                             ("型名", "STRING"),   # 1017 型名穿界:尾加第七入槽(1109 σ表槽摘除)
                             # 1218:E臂真负向编码件的两路输入(clip/装配层负面词)
                             ("clip", "CLIP"), ("负面文本", "STRING")],
            host_inputs=[("model", True, False), ("positive", True, False),
                         ("negative", True, False), ("latent", True, False),
                         ("型名", True, False),    # 1017:宿主 idx4 接根线 4410
                         ("clip", True, False), ("负面文本", True, False)],  # 1218:←[2] CLIPLoader / [6] 装配子图 negative
            note_id=QI21_ACC_NOTE_ID,   # 1004 D6b:加速子图 [7016] 负向生效档位 Note
            ks_cfgs=(1, 1),             # 1017 随刀 cfg4→1:原生档现值 cfg1(负向不参与
                                        # 采样);1004 D6a cfg4 负向真实生效旧口径退役
            viggle_class="SamplerCustomAdvanced", viggle_chain=QI21_VIG_CHAIN,  # 1008 官方参数化
            lora_class="ViggleTurboLora",  # 1008「完整发挥」:官方未合并加载(拒 bf16 合并丢 30%)
            panel_extra=(),  # 1109 用户令:σ表下沉 viggle 支路 [7020] 固化,qi21 面板回双控
            direct_lora=QI21_FIX_LORA_ID,  # 1009:直出支路挂 Fix v2.0(官方域,7026→7010)
            vig_fix_lora=None,             # 1016 用户令:共用Fix 实验臂结案拆除(1009 试效果→1016 定谳无用)
            style_lora=QI21_STYLE_LORA_ID, # 1018inkling 用户令:入口水墨 LoRA [7034]×0.3 三支路共吃
            banned_main_types=("easy compare",),
            gone_main_ids=(QI21_LORA_PB_ID, QI21_LORA_SW_ID, 177, 178, 179,
                           193, 194, 195, 196, 197, QI21_RR_POS_B_ID))
        # 1009 Fix v2.0 官方域挂件:文件/强度/扇出锚(e-n-v-y 官方工作流口径
        # LoraLoaderModelOnly×1.0;只喂直出支路,不碰 viggle 蒸馏链)
        # 1101晚 E 臂撤 turbo 后 E 改吃本共享件(0929 复用铁则单节点扇出);
        # 1101 Phase1 SCA 删:扇出面=直出采样器+E 缓存件两线(σ表件 7041 退役)
        _fx = _sg_nodes(_xsg(graph))[QI21_FIX_LORA_ID]
        assert _widget(_fx, 0) == FIX_LORA_FILE and _widget(_fx, 1) == 0.4, \
            f"qi21: [{QI21_FIX_LORA_ID}] 应={FIX_LORA_FILE!r} ×0.4(1106 终配;1009 挂件史)"
        _fx_fans = _fx["outputs"][0]["links"] or []
        _fx_targets = {_sg_links(_xsg(graph))[lid]["target_id"] for lid in _fx_fans}
        assert _fx_targets == {QI21_SAMPLER_ID, QI21_E_CHAIN["lazy"]}, \
            f"qi21: [{QI21_FIX_LORA_ID}] 扇出面应=直出采样器+E缓存件(1101 Phase1 σ表件退役),得 {_fx_targets}"
        # TE-Speed 槽不加(3c 死):主图节点类型白名单(宿主节点 type=子图 uuid 豁免)
        sg_ids = {sg["id"] for sg in _sgs(graph)}
        whitelist = {
            "UNETLoader", "CLIPLoader", "VAELoader", "EmptyLatentImage",
            "VAEDecode", "SaveImage", "MyQi21UpscaleGate", "MarkdownNote", "easy showAnything",
            "PrimitiveStringMultiline",
            # 0929 S3 收装:KSampler/LoRA/T8/选择件/seed/Reroute 全出主图册(入子图)
            # 1002 衔接批㉕㉖:SeedVR2 放大尾档四件组+rgthree 对比件入册(主图输出区)
            "SeedVR2LoadDiTModel", "SeedVR2LoadVAEModel", "SeedVR2VideoUpscaler",
            "Image Comparer (rgthree)",
            # 1119 v2 照抄皮肤件磨皮后续组:守卫三件(GetImageSize/ComfyMathExpression/
            # ImageScaleBy)+独立加载器+老式 KSampler 全退役;
            # 新式采样四件+分块两件+LoRA 二件入册(白名册钉类型,禁面另钉成员);
            # 1119 P3 alpha 旁路三件入册(Split/Join/ImageScaleToTotalPixels)
            "GemTiledUpscale", "GemTiledUpscaleStitch", "LoraLoaderModelOnly",
            "RandomNoise", "BasicGuider", "KSamplerSelect", "ManualSigmas",
            "SamplerCustomAdvanced",
            "SplitImageWithAlpha", "JoinImageWithAlpha", "ImageScaleToTotalPixels",
            "MaskToImage", "ImageToMask",
            # 1004 Phase D:编码器/画幅建议器迁主图(装配块旁三件 [4015][4015N][4018];
            # 1025 my21fast:[4015] 换类 MyQi21FastEncode+4015N 级联删,新类入册)
            "TextEncodeQwenImage21", "MyQi21FastEncode", "MyQi21WhSuggest",
            # 1007 布局整备:垫脚 Reroute 准入(优化集 OPTIMIZATION.md 布局④「治理手法与棘轮」sanctioned 消遮挡手法)
            "Reroute",
            # 1005 重锚:[401] MyQi21PromptPreview 正负双预览件入册(OUTPUT_NODE
            # 显示件,执行根非 SaveImage 上游属正常;no_orphans 同款豁免口径)
            "MyQi21PromptPreview",
        }
        for n in graph["nodes"]:
            if n.get("properties", {}).get("subgraph") in sg_ids:
                continue
            assert n["type"] in whitelist, \
                f"qi21 主图未知节点类型 {n['type']!r}(TE-Speed 槽不加,3c 已死归档;" \
                f"0929 S3 后支路机构亦不入主图白名单)"
        # 1004 D6b 新锚:加速子图 [7016] 负向生效档位 Note 内容要点(implement
        # Phase D 钦定文案;负向仅档1 生效/档0 无负槽/档2 蒸馏件恒1;
        # 1016turbo 换臂:档0 token 同笔改 Turbo 口径;1017 随刀 cfg4→1:
        # 档1 token 改「原生出图 cfg1·负向不参与采样」现口径)
        note = _sg_nodes(_xsg(graph))[QI21_ACC_NOTE_ID]
        txt = note["widgets_values"][0]
        for tok in ("负向仅档1", "原生出图 cfg1", "负向不参与采样", "cfg1 负向无口",
                    "蒸馏件 cfg恒1 负向无效"):
            assert tok in txt, \
                f"[{QI21_ACC_NOTE_ID}] 负向生效档位 Note 缺要点 {tok!r}(1004 D6b/1016turbo/1017 随刀钦定文案)"

    def test_steps_panel_is_effective_value(self):
        """0929 并行化(R6):steps 联动机构拆除——步数回归各支路 KSampler widget
        (加速子图内 [7]=40 官方完整档/[206]=359),面板值即执行值;此处锁旧
        steps 联动/档位件 id 全不在主图(防重跑回退),结构断言在共用断言器。"""
        nodes = _nodes(GRAPHS["qi21"])
        for gone in (177, 178, 179, 30):
            assert gone not in nodes, \
                f"qi21: 旧注入式件 [{gone}] 应已拆除(0929 并行化)"
        x_nodes = _sg_nodes(_xsg(GRAPHS["qi21"]))
        # 1008 官方参数化:qi21 viggle 支路步数=官方 6σ 表长(链内 CustomSigmas)
        if x_nodes[QI21_SAMPLER_VIG_ID]["type"] == "SamplerCustomAdvanced":
            # 1008 用户令:σ表=9点官方表(9步满血双段);1109 下沉 [7020] 固化 widget(面板已摘)
            _sig7020 = next(n for n in x_nodes.values() if n.get("id") == 7020)
            _n_sig = len([v for v in str(_sig7020["widgets_values"][0]).split(",") if v.strip()])
            assert sorted([x_nodes[QI21_SAMPLER_ID]["widgets_values"][K_SAMPLER_WV["steps"]],
                           _n_sig]) == sorted([STEPS_DIRECT, 9])
        else:
            assert sorted(n["widgets_values"][K_SAMPLER_WV["steps"]]
                          for n in (x_nodes[QI21_SAMPLER_ID], x_nodes[QI21_SAMPLER_VIG_ID])) \
                == sorted([STEPS_DIRECT, STEPS_VIGGLE])

    def test_subject_slot_defaults_to_library_renwen_example(self):
        types, _ = _qi21_truth()
        subject = _nodes(GRAPHS["qi21"])[QI21_SUBJECT_ID]
        assert subject["widgets_values"][0] == types[0][1], \
            "[400] 默认正向提示词应=库人物海报型例一(1006 批C 正名)"
        assert types[0][0] == "人物海报", "库首型应为人物(默认型锚)"

    def test_seed_single_source_fanout(self):
        """0929 R5:seed 单源共享(0929 S3:seed PrimitiveInt 居加速子图,value 经
        -10 seed 槽=宿主面板「seed」外露)——[207] 扇出 [7]/[206]/[198] 三支路
        seed 槽(一律 widget 转输入;T8 seed 输入化=research/05 §3 实证,无
        「留 widget」例外);改 seed 只动宿主面板一处,三支路同步。结构断言在
        _assert_accel_subgraph,此处锁口径迁移防回退。"""
        graph = GRAPHS["qi21"]
        x_nodes = _sg_nodes(_xsg(graph))
        seed = x_nodes[QI21_SEED_ID]
        assert seed["type"] == "PrimitiveInt" and seed["widgets_values"][:2] == [0, "fixed"], \
            f"[{QI21_SEED_ID}] seed 单源应 PrimitiveInt 默认 0 fixed,得 {seed.get('widgets_values')}"
        _seed_fans = ((QI21_SAMPLER_ID, "seed"),
                      (QI21_VIG_CHAIN["noise"], "noise_seed"))  # 1008 官方链噪声件
        # (1016turbo:turbo 臂复用同一噪声件 [7017]=seed 扇出仍恰两线,T8 线退役)
        for nid, want_name in _seed_fans:
            inp = next((i for i in x_nodes[nid]["inputs"] if i.get("name") == want_name), None)
            assert inp is not None and "widget" in inp and inp.get("link") is not None, \
                f"qi21 [{nid}].{want_name} 应 widget 转输入接 [{QI21_SEED_ID}](不再外露 widget)"
        assert not _by_type(graph, "PrimitiveInt"), \
            "qi21 主图应零 PrimitiveInt(seed 单源已迁加速子图)"

    # ── MyQi21DaojieBase 在场+三真源互锁(05 库↔qi21_bases.json↔工作流)────

    def test_qi21_base_node_present_and_combo_default(self):
        """[4010] MyQi21DaojieBase 在子图内:combo base 槽=widget 转输入接 -10 槽1
        (1005 重锚+1006 批C 正名:-10 槽序=0正向提示词/1型选择/2负向提示词,宿主面板
        「型选择」COMBO 十一选一=十型+自由);widgets 默认=人物;五出
        BASE/WIDTH/HEIGHT/透明值/负面词(2002 ⑯ 删「型名」第四出=三件零消费;
        1001 用户测试批 P1+P2;负面词=1005 案B Phase I 第五出):BASE 喂 [141]
        装配全文件.BASE;WIDTH/HEIGHT 原样直通子图
        width/height 出口(2004:建议器 [4018] 迁主图,九型 W/H 不再喂建议器,
        由主图 [4018] 经 [6] 出口回吃);透明值单扇出 [4014].透明模式(⑦ 纯
        BOOLEAN 子图内连线;槽位 5→4 随 ⑯ 前移,存量连线迁移表=research/slot-map.md §4);
        负面词单扇出 [4011].BASE负面(型负面出口,1005 案B);
        透明覆盖(optional 尾部入)=参数面 widget False(1005 重锚:「透明」面板槽
        随用户精简退役,透明自动跟型 rgba_default)。"""
        graph = GRAPHS["qi21"]
        sg_nodes, sg_links = _qi21_sg_nodes(graph), _qi21_sg_links(graph)
        bases = [n for n in sg_nodes.values() if n["type"] == "MyQi21DaojieBase"]
        assert len(bases) == 1 and bases[0]["id"] == QI21_SG_BASE_ID, \
            f"子图应恰 1 个 MyQi21DaojieBase[{QI21_SG_BASE_ID}]"
        node = bases[0]
        assert node["widgets_values"] == ["人物海报", False], \
            "[4010] combo 默认应=人物+透明覆盖 False(DEFAULT_BASE 钉死;⑯ 四出件)"
        base_inp = node["inputs"][0]
        assert base_inp["name"] == "base" and "widget" in base_inp, \
            "[4010].base 应为 widget 转输入(combo 经宿主面板外露)"
        bl = sg_links[base_inp["link"]]
        assert bl["origin_id"] == -10 and bl["origin_slot"] == 2 and bl["type"] == "COMBO", \
            "[4010].base 应接 -10 槽2(1006 八轮:型选择末位)"
        assert [i["name"] for i in node["inputs"]] == ["base", "透明覆盖"], \
            "[4010] 入槽应= base+透明覆盖(optional 尾部,P1 件侧接口面)"
        assert [o["name"] for o in node["outputs"]] == \
            ["BASE", "WIDTH", "HEIGHT", "负面词", "透明值", "型名"], \
            "[4010] 六出应为 BASE/WIDTH/HEIGHT/透明值/负面词/型名" \
            "(2002 ⑯ 删型名+大轮连带删 rgba_default=i2i [180] 迁透明值后收口;" \
            "负面词=1005 案B Phase I 第五出=型负面出口,追加最末存量槽序零漂移;" \
            "型名=1017 增档令回加第六出,base 入参原值直通=自动档路由信号)"
        assert node["outputs"][4]["type"] == "BOOLEAN", "[4010].透明值 槽型应 BOOLEAN(⑦)"
        assert sorted(node["outputs"][4]["links"] or []) == [326], \
            "[4010].透明值 单扇出(326→[4013];1006 八轮:[4010]独占[4013])"
        # 1017 型名穿界:第六出 STRING 单扇出 347→-20 边界出「型名」(存量 326/340 锚不动)
        assert node["outputs"][5]["type"] == "STRING", \
            "[4010].型名 槽型应 STRING(1017 自动档信号)"
        assert node["outputs"][5]["links"] == [TYPE_WIRE_OF_1017["qi21"]["asm_inner"][0]], \
            "[4010].型名 应单扇出(347→子图边界出「型名」;1017 型名穿界)"
        # 1005 案B Phase I:[4010].负面词(第五出,槽4)→[4011].BASE负面(inputs[1])
        # ——型负面出口接通装配器 merge(型负面,美术风格底座负面),修「型负面 36 条无
        # 出口死数据」断路(design §8.1 ①④)
        assert node["outputs"][3]["type"] == "STRING", \
            "[4010].负面词 槽型应 STRING(1005 案B 型负面出口)"
        assert node["outputs"][3]["links"] == [340], \
            "[4010].负面词 单扇出(340→[4013] 型负面;1006 七轮 [4011] 退役)"
        neg_link = sg_links[340]
        assert (neg_link["origin_id"], neg_link["origin_slot"],
                neg_link["target_id"], neg_link["target_slot"]) \
            == (QI21_SG_BASE_ID, 3, QI21_SG_PE_RW, 7), \
            "[4010].负面词→[4013].类型句负向 连线应 4010槽3→4013槽7(1008 底座-负向插槽后移)"
        # 1005 重锚:「透明」面板槽退役——透明覆盖=参数面 widget(link=None,
        # False 钉死;透明唯一来源=[4010] 参数面,经透明值槽3 连线 [4014])
        tmd = node["inputs"][1]
        assert tmd["name"] == "透明覆盖" and tmd.get("link") is None and "widget" in tmd, \
            "[4010].透明覆盖 应=参数面 widget(1005 重锚:透明面板槽退役)"
        # D6 契约锁(正式断言,A 域留位本批补):rgba_default 真源链=提取器内置名单
        # →qi21_bases.json 字段→本槽;四型集合=道具/多视图/高清人头/表情差分
        # (0929 用户拍板四型;设定卡=完整设定板默认不透明——1016 曾「翻真入列」
        # 五型,现值随源回退四型,以 json 现值为准)
        _bases = json.loads(QI21_BASES_JSON.read_text(encoding="utf-8"))["types"]
        _rgba_on = {e["zh"] for e in _bases if e.get("rgba_default") is True}
        assert _rgba_on == {"道具", "人物多视图", "高清人头", "表情差分", "人脸基准", "无衣物定妆"}, \
            f"qi21_bases.json rgba_default 六型集合漂移(0929 用户拍板四型;1022 人脸基准=第五型;1023 无衣物定妆=第六型),得 {sorted(_rgba_on)}"
        assert all(e.get("rgba_default") in (True, False) for e in _bases), \
            "qi21_bases.json rgba_default 应为显式布尔(缺字段/非布尔即红)"
        # 1006 七轮:[4011] 退役——BASE 直连 [4013].型底座(槽3,线337)
        assert QI21_SG_ASM_ID not in sg_nodes, "[4011] 应已退役(装配内置 [4013])"
        base_link = sg_links[337]
        assert base_link["origin_id"] == QI21_SG_BASE_ID and base_link["target_id"] == QI21_SG_PE_RW \
            and base_link["target_slot"] == 6, \
            "[4010].BASE 应直连 [4013].型底座 槽6(1008 底座-负向插槽后移;1006 曾槽5)"
        # W/H(1004 重锚):[4010] WIDTH/HEIGHT 原样直通子图 width/height 出口
        # (42/43 线;建议器 [4018] 迁主图后经 [6] 出口回吃,主图侧锚在
        # test_qi21_latent_fed_by_subgraph_width_height)
        # 1006 八轮:W/H 经 [4013] 转发(不再直通 -20;[4010]全出独占[4013])
        for out_slot, out_name in ((1, "WIDTH"), (2, "HEIGHT")):
            l = sg_links[node["outputs"][out_slot]["links"][0]]
            assert l["target_id"] == QI21_SG_PE_RW, \
                f"[4010].{out_name} 应只进 [4013](1006 八轮独占),得 {l}"


    def test_qi21_bases_json_interlocks_library(self):
        """qi21_bases.json 数据面契约(1004 Phase A/E 重锚:正负拆开+库降级)。
        1004 起 05 库头部声明「设计规范与决策记录;提示词真源=qi21_bases.json」
        ——旧「前九条逐字=05 库②层」互锁废止(数据=正负拆开瘦身版,库围栏=旧
        全本设计记录);本测试改锁数据自洽面:十档同序/自由档兜底/画幅档官方
        枚举/正向零禁令句(正负拆开硬口径)/中文负面词在场/美化版锚词/四型
        透明声明段+退役背景职责句零回潮。"""
        types, _ = _qi21_truth()
        qi21 = json.loads(QI21_BASES_JSON.read_text(encoding="utf-8"))["types"]
        assert len(qi21) == 14, f"qi21_bases.json types 应十四档(十三型+自由,1023 无衣物定妆入列;1022 人脸基准入列),得 {len(qi21)}"
        assert [e["zh"] for e in qi21[:10]] == [t[0] for t in types], \
            "qi21_bases.json 前十档 型名/顺序应与 05 库同序(型录序=使用序;1021/1022 新型候实弹后入 canon)"
        free = qi21[13]
        assert free["zh"] == "自由" and free["positive_text"] == "" \
            and free["aspect_ratio"] == "1:1 (Square)" and free["megapixels"] == 1.0 \
            and free.get("rgba_default") is False, \
            f"qi21_bases.json 末位应为「自由」档(BASE空/1:1 1.0MP/rgba_default=false),得 {free}"
        # 画幅档:官方 ResolutionSelector 枚举 8 档逐字串 + MP 数值域;多视图=
        # Q2.1侧公式档 3:4/1.8(1008 快出档缩编,用户令 1-2MP 快出+后放大;
        # 0927 旧档 3:4/4.2 退役入 git 史)。override 双口径如实记:K2 侧件
        # (my_daojie_base)消费 override 直出 json 现值(多视图=1824×1024,
        # 1017 左头肩+右三视图口径;更旧四宫格/六格方档已入 git 史),
        # Q2.1 侧件
        # (my_qi21_base)不消费 override(消费面忽略)=分张产线口径,两件各取
        # 所需共享同一数据集(1004 集中地后 K2/Q2.1 单文件双口径)
        _aspects = {"1:1 (Square)", "2:3 (Portrait Photo)", "3:2 (Photo)",
                    "3:4 (Portrait Standard)", "4:3 (Standard)",
                    "9:16 (Portrait Widescreen)", "16:9 (Widescreen)",
                    "21:9 (Ultrawide)"}
        for e in qi21[:10]:
            assert e["aspect_ratio"] in _aspects, \
                f"qi21_bases.json「{e['zh']}」aspect_ratio 应=官方枚举,得 {e['aspect_ratio']!r}"
            assert 0.5 <= e["megapixels"] <= 8.0, \
                f"qi21_bases.json「{e['zh']}」megapixels 数值域异常,得 {e['megapixels']}"
        mv = next(e for e in qi21 if e["zh"] == "人物多视图")
        assert (mv["aspect_ratio"], mv["megapixels"]) == ("16:9 (Widescreen)", 1.8), \
            "qi21_bases.json「人物多视图」画幅档应=16:9横幅 1:1.8(1017 用户令,旧1:1四宫格入史)"
        assert mv.get("resolution_override") == [1824, 1024], \
            "qi21_bases.json「人物多视图」override 应短边至少1024：[1824,1024]"
        # 1004 正负拆开硬口径:positive_text=正向描述文体,禁令句(禁止/不得/
        # 默认禁止)应拆入 negative_text,正向残留即红
        for e in qi21[:10]:
            for w in ("禁止", "不得", "默认禁止"):
                assert w not in e["positive_text"], \
                    f"qi21_bases.json「{e['zh']}」positive_text 残留禁令句 {w!r}(1004 正负拆开)"
            assert e["negative_text"], \
                f"qi21_bases.json「{e['zh']}」negative_text 应非空(1004 中文负面)"
        # 中文负面词锚(1004:负面=中文逗号清单,头部基线四词)
        for e in qi21[:10]:
            low = e["negative_text"]
            assert "模糊" in low and "水印" in low, \
                f"qi21_bases.json「{e['zh']}」negative_text 缺基线负面词(模糊/水印)"
        # 美化版锚词抽验(人物海报型):纯画法骨
        renwu = qi21[0]["positive_text"]
        for kw in ("细线", "矿物色质感鲜泽通透", "平整色面"):  # 1018typebg 底座化锚随源(锚改底座化核心词,不锚云雾句措辞——并行雾句迭代免误伤);1010 多彩升档锚随源(低对比色面→色彩分明的成片色面);1009 去彩锚随源(细彩线→细线);前锚 1008 删词刀第三轮「淡墨晕染」退役
            assert kw in renwu, f"qi21_bases.json 人物 positive_text 缺美化版锚词 {kw}"
        for bad in ("眉眼", "发丝", "衣褶如", "骨相"):
            assert bad not in renwu.split("\n")[0], f"人物②层残留物象词 {bad}(纯画法零物象骨)"
        # 1004 数据实况:多彩配色行在文内(拆分后行序=…多彩行+衣物完整性截短句收尾)
        assert any(ln.startswith("主体设色配比") for ln in renwu.split("\n")), \
            "人物 positive_text 应含④配色行(1008 用户令主体化)"
        assert renwu.split("\n")[-1].startswith("主体设色配比"), \
            "人物 positive_text 末行应=④配色行(1008 A+B清偿:鞋靴/完整性两规则行退役后配色行收尾)"
        # 1004 重锚(design §一 钦定):人物系②层=「主体的单人立绘」开头的纯正向
        # 底座(design.md §一样例「主体的单人立绘…(449字纯正向)」);
        # 旧 0928 底座级透明声明段随统一底座让渡——透明语义现由 [4014] 合成器
        # rgba 节中文头尾句承载(锚在 test_pe_group:RGBA_HEAD_ZH/RGBA_TAIL_ZH/
        # w1_closing);道具型保留定式句(尺寸标注设定图,1002 Q2 裁定不透明特例)
        # 1008 S3 三型差异化重锚:分镜剧情图退出统一立绘锁(4fa15e9 素材+㉗ 重写
        # =单格叙事帧开头,叙事画面取景自由、可多人;头身比锚随 1002 ㉒「分镜
        # 不锚」同批退役;断言分层职责,不冻结 1004 压平旧文案)
        renwu_xi = {"人物海报", "美宣", "人物多视图", "高清人头", "表情差分"}
        # 1008 用户令:三透明型改各设定图开头(单人立绘=多视图自相矛盾,硬伤清退)
        _OPEN = {"人物多视图": "同一角色的多视图设定参考图", "高清人头": "单一角色的正面头颈特写素材",
                 "表情差分": "同一角色的九宫格脸部表情差分表", "美宣": "主体的叙事美宣画面",
                 "设定卡": "同一角色的完整横向角色设定板"}  # 1015 十型新丁:多区档案设定卡开头锁
        for e in qi21[:10]:
            if e["zh"] in _OPEN:
                assert e["positive_text"].startswith(_OPEN[e["zh"]]), \
                    f"qi21_bases.json「{e['zh']}」应={_OPEN[e['zh']]}开头(1008 用户令)"
            elif e["zh"] in renwu_xi:
                assert e["positive_text"].startswith("主体的单人立绘"), \
                    f"qi21_bases.json「{e['zh']}」应=立绘底座开头(1004 design §一)"
        fj = next(e for e in qi21 if e["zh"] == "分镜剧情图")
        assert fj["positive_text"].startswith("一幅单格叙事画面"), \
            "qi21_bases.json「分镜剧情图」应=单格叙事帧开头(1008 S3 三型差异化)"
        assert "头身比" not in fj["positive_text"], \
            "分镜剧情图不锚头身比(1002 ㉒ 型格差异;1008 S3 随差异化恢复)"
        # retired 零回潮(0928):道具型=唯一保留定式句的透明特例型,专项检查;
        # 其余三型已并统一立绘底座(模板自带「均匀柔光,浅净平涂的底」=正向画法
        # 描述,非旧背景职责句,不在本谓词域)
        retired = ("底面浅净一色", "器影贴近器身", "整页如一页器物图纸", "纯色平涂底",
                   "各格底色相同", "纯浅净一色背景", "画面疏朗安静")
        dao_e = next(e for e in qi21 if e["zh"] == "道具")
        resid = [p for p in retired if p in dao_e["positive_text"]]
        assert not resid, f"qi21_bases.json「道具」残留退役背景职责句: {resid}"
        dao = next(e for e in qi21 if e["zh"] == "道具")
        assert "器物设定图" in dao["positive_text"], \
            "道具型定式句随 1008 用户令去文字化(标注系统退役)"

    def test_lock_constant_present_and_always_wired(self):
        """美术风格底座常量迁参数面(1001 S8 R7 集成,裁定A):[141] 装配全文件
        widgets_values[锁层A全文 位]=库首节美术风格底座常量 全文逐字(原 [110] 常量件迁入
        节点参数面,恒挂=装配公式第三段固定拼入,不经开关不随型);multiline
        大框(Q4「固定句都要输入框」)。"""
        graph = GRAPHS["qi21"]
        sg_nodes, sg_links = _qi21_sg_nodes(graph), _qi21_sg_links(graph)
        # 1006 七轮:[4011] 退役——美术风格底座 唯一在档位=qi21_bases.json art_style_base(热读)
        lock_a = _wf_lock_a()
        assert lock_a.startswith("美术风格底座：") and "白描式线条塑形" in lock_a \
            and "简洁明暗色块" in lock_a, \
            "美术风格底座 真源(qi21_bases.json)应保有 风格底座/线描优先/罩染通透 三段骨架(1009 删质量词「成片质量」)"
        assert QI21_SG_ASM_ID not in _qi21_sg_nodes(GRAPHS["qi21"]), \
            "[4011] 应已退役(1006 七轮:三层装配内置 [4013] AI扩写)"

    def test_default_assembly_equals_library_composition(self):
        """默认人物海报型:装配全文=[24]主体句+[150]BASE(qi21_bases.json 人物,逐字=库)
        +[141] 锁层A全文参数 逐字组合(画布行序①②(增量锁)④③,库直写行序①②③④
        ——层内容零差异;1001 S8:美术风格底座自 [110] 常量件迁 [141] 参数面)。"""
        graph = GRAPHS["qi21"]
        nodes = _nodes(graph)
        sg_nodes = _qi21_sg_nodes(graph)
        qi21 = {e["zh"]: e for e in
                json.loads(QI21_BASES_JSON.read_text(encoding="utf-8"))["types"]}
        # 1004 重锚:三段=主体句([400] 默认=库人物①例,锚在 test_subject_slot)
        # +人物 positive_text(数据真源)+美术风格底座参数面(_wf_lock_a 横锁)——库四层
        # 组合互锁随 A4 库降级废止,此断言退化为参数面自洽组合锁(任一段被误
        # 清空/换型即红)
        # 1006 七轮:[4011] 退役——三段组合语义=MyQi21ApiPE.rewrite 内置装配
        # (件侧单测逐字锁);此处改锁三段真源全部非空可得
        parts = [_widget(nodes[QI21_SUBJECT_ID], 0),
                 qi21["人物海报"]["positive_text"], _wf_lock_a()]
        assert all(str(x).strip() for x in parts), \
            "内置装配三段(主体句/型底座/美术风格底座)须全部非空可得"

    def test_pe_group_and_rgba_switch_inside_subgraph(self):
        """PE/透明承袭(1005 重锚:管线前移版,PE 路由全在子图内):
        [4013]=API版PE MyQi21ApiPE(1006 换装:LM Studio 27B+教材热读,参数=PE_API_PARAMS),
        **prompt←[4012].PE路主体句(1005 重锚:PE 开关路由前移,pe关=[4013] 不进
        执行图零装载;旧「[141].装配全文 直喂 Q1=B+」随管线前移退役)**;
        [4021] MyQi21SubjectSelect 五入(主体句/PE出文/PE宽高比/主体句负面/pe开关)
        三出(选定主体句/宽高比/主体句负面;主体句负面←-10 槽3,透传 [4011] 槽3);
        [4011] 装配器四连线槽(BASE/BASE负面/主体句/主体句负面;锁层A全文=参数面
        widget);负面词=三源合并(BASE负面+美术风格底座负面+主体句负面);
        [4014]=MyQi21FinalOutput(1005 ㊄:t2i 不再用 MyQi21PromptSelect)——
        optional 恰 3 槽 装配全文/负面词直写/透明模式,零 widget 参数框(RGBA 头尾
        /W1 走 qi21_bases.json rgba 节热读),零 PE 槽;[210] 三态件退役存续。"""
        graph = GRAPHS["qi21"]
        nodes, links = _nodes(graph), _links(graph)
        sg_nodes, sg_links = _qi21_sg_nodes(graph), _qi21_sg_links(graph)
        pe = sg_nodes[QI21_SG_PE_RW]
        assert pe["type"] == QI21_PE_CLASS, \
            f"[{QI21_SG_PE_RW}] 应为 {QI21_PE_CLASS}(1006 API版PE换装,类名逐字,子图内)"
        assert pe["widgets_values"] == PE_API_PARAMS[:6] + [False], \
            f"PE API 参数应保留六配置并保存第七开关 False，得 {pe['widgets_values']}"
        # 1006 五轮:AI扩写=装配后终炼(所有提示词经过AI)——装配全文/负面词←[4011] 双出
        # 1006 六轮(问题5/7):[4010] 全五出直连——+画幅宽←.1(338)/画幅高←.2(339)
        # /型负面←.4(340);十二入全 forceInput 纯槽(问题6:带名连线点)
        want_ins = [("系统提示词", 4030, 0), ("色卡", 4031, 0), ("美术风格底座-正向", 4032, 0), ("美术风格底座-负向", 4032, 1),
                    ("正向提示词", -10, 0), ("负向提示词", -10, 1),
                    ("类型句正向", 4010, 0), ("类型句负向", 4010, 3),
                    ("画幅宽", 4010, 1), ("画幅高", 4010, 2),
                    ("透明模式", 4010, 4)]
        got_ins = [(i["name"], sg_links[i["link"]]["origin_id"], sg_links[i["link"]]["origin_slot"])
                   for i in pe["inputs"]]
        assert got_ins == want_ins, f"[4013] 十入应= {want_ins}(1006 七轮:装配内置,[4011] 退役),得 {got_ins}"
        # 1006 九轮:三专用类(零控件零下拉,节点即管道;用户令「选择的控件不需要」)
        for nid, sec, cls in ((4030, "系统提示词", "MyQi21系统提示词"),
                              (4031, "色卡", "MyQi21色卡"),
                              (4032, "美术风格底座", "MyQi21美术风格底座")):
            tn = sg_nodes[nid]
            assert tn["type"] == cls and len(tn.get("widgets_values",[""])[0]) > 100, \
                f"[{nid}] 应为 {cls}+内容预填>100字,得 type={tn['type']}"
        assert [o["name"] for o in pe["outputs"]] == \
            ["正向提示词", "负向提示词", "透明模式", "画幅宽", "画幅高"], \
            "[4013] 五口出(1006 八轮:正/负文本+宽/高/透明转发)"
        # 1006 重锚:种子文 widget 与 clip 槽均随 API 版换装退役(唯一入槽=prompt 槽0;
        # 扩写大脑=LM Studio 常驻,引擎不再载 pe_t2i 检查点)
        # 1002 ⑬:宿主 pe_clip 槽已撤(主图零 PE TE;连线 link31 退役删除)
        assert "pe_clip" not in [i["name"] for i in nodes[QI21_HOST_ID]["inputs"]], \
            "[6] 宿主应无 pe_clip 槽(1002 ⑬)"
        # ── [4012] PE开关(1006 四轮退役:AI扩写恒开,主体句直连 [4013];
        # LM Studio 不在=节点透传兜底=旧直写路等价;件与类留档=回滚杠杆)──
        # ── [4021] MyQi21SubjectSelect(1006 五轮退役:AI 恒开,选择无意义)──
        # ── [4011] 装配全文件(裁定A上游):接口面+四连线槽 ──
        # 1005 重锚:负面三源合并=BASE负面+美术风格底座负面(参数面现读)+主体句负面;
        # 锁层A全文=参数面 widget(真值 widgets_values 末位),不入 inputs
        # 1006 七轮:[4011] 退役(装配内置 [4013];主体句/负面边界线 331/332 随亡,
        # 外部正/负向提示词经 335/336 直连 [4013] 槽4/5)
        # ── [4014] MyQi21FinalOutput(1005 ㊄:t2i 专用最终输出件)──
        # optional 恰 3 槽+零 widget 参数框+零 PE 槽(RGBA 头尾/W1=JSON 热读)
        sel = sg_nodes[QI21_SG_SEL_ID]
        assert sel["type"] == QI21_SG_FINAL_CLASS, \
            f"[4014] 应为 {QI21_SG_FINAL_CLASS}(1005 ㊄:t2i 不再用 MyQi21PromptSelect)"
        assert [i["name"] for i in sel["inputs"]] == \
            ["正向提示词", "负向提示词", "透明模式"], \
            "[4014] optional 恰 3 槽=正向提示词/负向提示词/透明模式(1006 五轮:AI 扩写产物直入;零 PE 槽)"
        assert sel.get("widgets_values") == [], \
            "[4014] 零 widget 参数框(1005 ㊄ 用户令:RGBA/W1 走 JSON 热读)"
        assert [o["name"] for o in sel["outputs"]] == ["进编码正向文本", "进编码负向文本"], \
            "[4014] 双出应=进编码正向文本/进编码负向文本(1004 Phase B 双口化存续)"
        # 件级接口面互锁(required 恒空+optional 3 槽;防件侧漂移)
        fo_cls = _load_my_node_class(QI21_SG_FINAL_CLASS)
        assert fo_cls is not None, "MyQi21FinalOutput 应可现读加载"
        _it = fo_cls.INPUT_TYPES()
        assert _it.get("required") == {} and list(_it.get("optional", {})) == \
            ["正向提示词", "负向提示词", "透明模式"], \
            "MyQi21FinalOutput 接口面漂移(1006 五轮:required 空+optional 恰 3 槽=正/负向提示词+透明)"
        pos_l = sg_links[sel["inputs"][0]["link"]]
        assert (pos_l["origin_id"], pos_l["origin_slot"]) == (QI21_SG_PE_RW, 0), \
            "[4014].正向提示词 应接 [4013] AI扩写 口0(1006 五轮:AI 终炼直入最终输出)"
        neg_l = sg_links[sel["inputs"][1]["link"]]
        assert (neg_l["origin_id"], neg_l["origin_slot"]) == (QI21_SG_PE_RW, 1), \
            "[4014].负向提示词 应接 [4013] AI扩写 口1(1006 五轮:负面经 AI 精炼)"
        tm_l = sg_links[sel["inputs"][2]["link"]]
        assert (tm_l["origin_id"], tm_l["origin_slot"]) == (QI21_SG_PE_RW, 2), \
            "[4014].透明模式 应接 [4013] AI扩写 口2 透明模式(1006 八轮转发)"
        # 双出文本经子图出口 STRING 喂主图 [4015]/[4015N](1004 编码迁出存续)
        assert sel["outputs"][0]["links"] == [322], \
            "[4014].进编码正向文本 应单扇出(322→子图出口槽0 positive,主图 [4015].text 源)"
        assert sel["outputs"][1]["links"] == [323], \
            "[4014].进编码负向文本 应单扇出(323→子图出口槽1 negative,主图 [4015N].text 源)"
        # 1006 四轮:wh_ratio/PE启用? 两出口随 AI扩写恒开退役(四出=positive/
        # negative/width/height;断言在 test_subgraph_outputs_feed_sampler_latent_and_preview)
        # RGBA 官方头尾+W1 热读真源(1005 重锚:参数框退役后真源=qi21_bases.json
        # rgba 节,MyQi21FinalOutput import 时热读 head/tail/w1_closing;英文备档=
        # head_en/tail_en。词族剥离 strip_lexicon 随 PE 剥离段退役出 t2i 链——
        # 本件禁过剥离(装配全文=纯中文三层),词族文件存在性锚在文件在册测试)
        _rgba = json.loads(QI21_BASES_JSON.read_text(encoding="utf-8"))["rgba"]
        assert _rgba["head"] == RGBA_HEAD_ZH, \
            "qi21_bases.json rgba.head 应=中文头句逐字(1004 随库中文化;[4014] 热读)"
        assert _rgba["tail"] == RGBA_TAIL_ZH, \
            "qi21_bases.json rgba.tail 应=中文尾句逐字(1004 随库中文化;[4014] 热读)"
        assert isinstance(_rgba.get("w1_closing"), str) and _rgba["w1_closing"], \
            "qi21_bases.json rgba.w1_closing 应非空(透明路收束句,[4014] 热读)"
        # ── 1005 重锚:透明面板槽退役 ──
        # 透明唯一来源=[4010] 参数面 透明覆盖(False 钉死),经透明值槽3 连线
        # [4014].透明模式(上方 tm_l 锁);子图 -10 恰 4 槽,无「透明」
        assert "透明" not in {s["name"] for s in _qi21_sg(graph)["inputs"]}, \
            "子图 -10 应无「透明」槽(1005 用户精简:透明自动跟型)"

    def test_pe_rewrite_output_consumers_all_lazy(self):
        """[4013] AI扩写出线消费(1006 五轮重锚:AI 恒开+OUTPUT_NODE,懒谓词退役)。

        旧语义(pe关×联动关⇒[4013] 零执行零装载,R7.1)随 1006 四/五轮归零:
        AI扩写恒开(唯一旁路=LM Studio 不在时节点内透传,同节点不等价于不执行)。
        新守卫:①[4013] OUTPUT_NODE=True(执行根,恒进执行图);②出线恰两 consumers
        =[4014] MyQi21FinalOutput.正向提示词/负向提示词(声明面在 INPUT_TYPES)。"""
        graph = GRAPHS["qi21"]
        sg_nodes, sg_links = _qi21_sg_nodes(graph), _qi21_sg_links(graph)
        pe = sg_nodes[QI21_SG_PE_RW]
        assert pe["type"] == QI21_PE_CLASS, \
            f"[{QI21_SG_PE_RW}] 应为 {QI21_PE_CLASS}(1006 五轮,谓词域锚)"
        cls = _load_my_node_class(QI21_PE_CLASS)
        assert cls is not None and getattr(cls, "OUTPUT_NODE", False) is True, \
            "MyQi21ApiPE 应 OUTPUT_NODE=True(1006 四轮:恒执行+ui 展示载荷)"
        fin = _load_my_node_class("MyQi21FinalOutput")
        fin_opt = fin.INPUT_TYPES()["optional"]
        for out in pe["outputs"]:
            for lid in (out.get("links") or []):
                l = sg_links[lid]
                assert l["target_id"] in (4014, -20), \
                    f"[4013].{out['name']} 消费者应=[4014] 最终输出(1006 五轮),得 link{lid}→{l['target_id']}"
                if l["target_id"] == -20:
                    continue  # 1006 八轮:宽/高出口线→-20 子图出口(非 [4014] 消费)
                slot_name = sg_nodes[4014]["inputs"][l["target_slot"]]["name"]
                assert slot_name in fin_opt, \
                    f"[4014].{slot_name} 应在 MyQi21FinalOutput INPUT_TYPES 声明面"

    def test_case_b_negative_truth_chain_1005(self):
        """1005 案B Phase I 负向全链真值锚(design §8.1):结构锚(4010 第五出
        →4011 BASE负面→4014 负面词直写)之上,钉「文本在链上流动后的真值」——

        ① 底座第五出真值:MyQi21DaojieBase.run.负面词=qi21_bases.json
           types[].negative_text(型负面,人物海报型=36 条全角逗号清单);
        ② 装配真值:负面词=merge(BASE负面, 美术风格底座负面)=型负面在前+美术风格底座负面
           在后(全角逗号清单=整段一 token,两段半角", "拼接;整 token 相等
           去重——my_styles._merge_negative 单源,K2 同款);
        ③ 合成器真值:pe开直写优先(直写非空恒胜 PE负面;空档才兜底),
           pe关=直写——修前 PE 编造词恒胜=26+36 条真负面零命中断路
           (实弹 1/2-negative.txt 证实在档)。"""
        bases = json.loads(QI21_BASES_JSON.read_text(encoding="utf-8"))
        renwu_neg = next(e["negative_text"] for e in bases["types"]
                         if e["zh"] == "人物海报")
        lock_neg = bases["art_style_base"]["negative_text"]
        assert renwu_neg and lock_neg and renwu_neg != lock_neg
        # ① 底座第五出(件级锚在 test_my_qi21_base;此处契约侧联动钉)
        base_cls = None
        try:
            from comfyui.my_nodes.nodes.my_qi21_base import (
                MyQi21DaojieBase as base_cls)
        except ImportError:  # pragma: no cover - 包路径缺席(直载家法兜底)
            base_cls = None
        if base_cls is not None:
            assert base_cls().run("人物海报")[3] == renwu_neg, \
                "[4010].负面词 第四出应=人物海报型 negative_text 逐字(1005 案B)"
        # ② 装配真值:merge(型负面, 美术风格底座负面)——同一 _merge_negative 计算,
        # 锚=「型负面在前,美术风格底座在后」拼接形与去重形
        asm_cls = _load_my_node_class(QI21_SG_ASM_CLASS)
        assert asm_cls is not None, "MyQi21PromptAssembly 应可现读加载"
        asm = asm_cls()
        truth = asm.assemble(主体句="s", BASE="b", BASE负面=renwu_neg,
                             锁层A全文="l")[1]
        _layers_spec = _ilu.spec_from_file_location(
            "qi21_contract__qi21_layers",
            _TESTS_DIR.parent / "my_nodes" / "nodes" / "_qi21_layers.py")
        _layers_mod = _ilu.module_from_spec(_layers_spec)
        _layers_spec.loader.exec_module(_layers_mod)
        assert truth == ", ".join(_layers_mod.merge_negative_tokens(renwu_neg, lock_neg)), \
            "负面词直写真值应=型负面粒状在前+底座负面粒状在后(1005 案B;1108 单源粒状;直写进编码)"
        assert asm.assemble(主体句="s", BASE="b", BASE负面=lock_neg,
                            锁层A全文="l")[1] == ", ".join(
            _layers_mod.merge_negative_tokens(lock_neg)), \
            "整 token 相等去重:BASE负面=整段美术风格底座负面→粒状裸输出(合并不复读;1108 形)"
        # ③ 合成器真值:直写优先/空档兜底(pe关=直写不变量)
        sel_cls = _load_my_node_class(QI21_SG_SEL_CLASS)
        assert sel_cls is not None, "MyQi21PromptSelect 应可现读加载"
        sel = sel_cls()
        got = sel.compose(pe开关=True, 透明模式=False, 装配全文="a",
                          PE出文="p", 负面词直写=truth, PE负面="PE编造词")
        assert got[1] == truth, \
            "pe开:直写真值(型+美术风格底座)非空应恒胜 PE负面(1005 案B 直写优先)"
        got_fb = sel.compose(pe开关=True, 透明模式=False, 装配全文="a",
                             PE出文="p", 负面词直写="", PE负面="PE编造词")
        assert got_fb[1] == "PE编造词", "pe开:直写空档→PE负面兜底(⑮ 对调)"
        got_off = sel.compose(pe开关=False, 透明模式=False, 装配全文="a",
                              负面词直写=truth, PE负面="PE编造词")
        assert got_off[1] == truth, "pe关:直写恒胜(不变量,透明/PE负面 不参与负向)"

    def test_subgraph_outputs_feed_sampler_latent_and_preview(self):
        graph = GRAPHS["qi21"]
        sg = _qi21_sg(graph)
        # 1006 四轮:四出=positive/negative/width/height(wh_ratio/PE启用? 随
        # AI扩写恒开退役;[4018] wh_ratio/联动开关 未接=恒九型直通);
        # 1017 型名穿界:尾加「型名」STRING 出([4010] 型名穿 -20 边界)
        assert [o["name"] for o in sg["outputs"]] == \
            ["positive", "negative", "width", "height", "型名"], \
            "子图输出应为 positive/negative/width/height/型名(1006 四轮四出+1017 型名尾加;1108 撤透明模式)"
        host = _nodes(graph)[QI21_HOST_ID]
        assert [o["type"] for o in host["outputs"]] == \
            ["STRING", "STRING", "INT", "INT", "STRING"]
        # 编码链:主图 [4015] 吃 [6].positive(STRING)出 CONDITIONING
        # (1025 my21fast:负向编码[4015N] 级联删除籍;[6].negative 槽改单喂 [401] 预览)
        for host_slot, te_id, tag in ((0, QI21_MAIN_TE_ID, "主编码"),):
            te = _nodes(graph)[te_id]
            assert te["type"] == "MyQi21FastEncode", f"{tag}应为 MyQi21FastEncode(1025 手术)"
            t_l = _links(graph)[next(i["link"] for i in te["inputs"] if i["name"] == "prompt")]
            assert (t_l[1], t_l[2]) == (QI21_HOST_ID, host_slot), \
                f"{tag}.prompt 应接 [6] 槽{host_slot} STRING 出口(1004 编码迁出子图)"
        # 1005 重锚:[401]=MyQi21PromptPreview 正负双槽预览件(OUTPUT_NODE 显示件,
        # 单件双入替代旧 easy showAnything 双预览;非 SaveImage 上游属正常)
        previews = _by_type(graph, "MyQi21PromptPreview")
        assert len(previews) == 1 and previews[0]["id"] == QI21_PREVIEW_ID, \
            "应恰 1 个 MyQi21PromptPreview 预览件=[401](1005 重锚)"
        pv = previews[0]
        assert [i["name"] for i in pv["inputs"]] == ["正向提示词", "负向提示词"], \
            "[401] 双入应=正向提示词/负向提示词(1005 正负双预览)"
        # 正向←[6].positive 槽0/负向←[6].negative 槽1(与两编码器同源;1005 重锚)
        pv_l = _links(graph)[pv["inputs"][0]["link"]]
        assert (pv_l[1], pv_l[2]) == (QI21_HOST_ID, 0), \
            "预览.正向提示词 应接 [6].positive 输出(槽0;与主编码同源)"
        pv_neg = _links(graph)[pv["inputs"][1]["link"]]
        assert (pv_neg[1], pv_neg[2]) == (QI21_HOST_ID, 1), \
            "预览.负向提示词 应接 [6].negative 输出(槽1;与负向编码同源;1005 重锚)"
        assert pv["pos"][0] > host["pos"][0], "预览节点应在 [6] 宿主右侧(横向排版)"
        # 0925 归位裁定:节点标题零道劫前缀(原生=type 名+可选注释/自研核心件=描述性
        # 功能名);道劫只留 Group 框/子图名/MarkdownNote 说明卡
        assert "道劫" not in (pv.get("title") or ""), \
            f"预览节点标题应零道劫前缀(0925 归位),得 {pv.get('title')!r}"
        assert "提示词预览" in (pv.get("title") or ""), \
            f"预览节点标题应为提示词预览功能名(1001 S1 更名「最终提示词预览」),得 {pv.get('title')!r}"
        for scope, nodes_ in (("主图", graph["nodes"]),
                              *[(f"子图[{s['name'][:6]}]", s["nodes"]) for s in _sgs(graph)]):
            for n in nodes_:
                if n["type"] != "MarkdownNote" and "道劫" in (n.get("title") or ""):
                    raise AssertionError(
                        f"{scope} node{n['id']} 标题含道劫前缀(0925 归位:节点标题零道劫): "
                        f"{n.get('title')!r}")


    # ── 布局契约(从上到下=阶段行,行内从左到右;group 收敛)──────────────

    def test_subgraph_row_layout_top_to_bottom(self):
        """子图排版=横向带(1022 连线治理):主流程左→右零左向线。
        带0(y<560)=说明卡[4100]宽1330、顶部居中独占;
        带1(560-1560)=上下排列的系统提示词/色卡[4030/31];
        带2(1560-2000)=风格[4032]→AI扩写[4013]→最终输出[4014];
        带3(2000+)=类型句选择[4010];
        带成员按 id 锚定防回退。"""
        graph = GRAPHS["qi21"]
        sg_nodes = _qi21_sg_nodes(graph)
        def band_of(y: float) -> int:
            return 0 if y < 560 else (1 if y < 1560 else
                                      (2 if y < 2000 else 3))
        bands: dict[int, list[int]] = {}
        # Reroute=布局家具(垫脚消遮挡),不入带成员锚(1007:随出口销重排进带1,豁免)
        for n in _qi21_sg(graph)["nodes"]:
            if n.get("type") == "Reroute":
                continue
            bands.setdefault(band_of(n["pos"][1]), []).append(n["id"])
        assert len(bands) >= 2, f"子图带数,得 {sorted(bands)}"
        # 说明卡维持顶部独占；风格贴近扩写主链，减少跨带连线。
        want_bands = {
            0: [4100],                        # 顶部说明卡独占
            1: [4030, 4031],                  # 系统提示词与色卡
            2: [4032, 4013, 4014],            # 风格→扩写→输出主链
            3: [4010],                        # 底带:类型句选择
        }
        for b, want in want_bands.items():
            got = sorted(bands.get(b, []))
            assert got == sorted(want), f"带{b} 成员漂移: 应 {sorted(want)} 得 {got}"
        # 各带内 x 严格递增(零左向零同列;S8 后节点数组序无生成器数据流序锚,
        # 改按 x 值判——关键链序由下方 4013<4021<4011<4014 链位断言锁)
        for b in sorted(bands):
            xs = sorted(sg_nodes[nid]["pos"][0] for nid in bands[b])
            assert all(x2 > x1 for x1, x2 in zip(xs, xs[1:])), \
                f"带{b} 带内 x 非严格递增(应从左到右零同列): {xs}"
        # 1006 七轮链位(全主排右向):[4010]底座→[4013]AI扩写(装配内置)→[4014]最终输出
        assert sg_nodes[QI21_SG_BASE_ID]["pos"][0] < sg_nodes[QI21_SG_PE_RW]["pos"][0], \
            "链序:[4010] 底座应在 [4013] AI扩写 左侧(1006 七轮:装配内置)"
        assert sg_nodes[QI21_SG_PE_RW]["pos"][0] < sg_nodes[4014]["pos"][0], \
            "链序:[4013] AI扩写应是倒数第二,[4014] 最终输出压轴"
        # 带间净距 ≥100
        band_tops = {b: min(sg_nodes[nid]["pos"][1] for nid in ids) for b, ids in bands.items()}
        band_bottoms = {b: max(sg_nodes[nid]["pos"][1] + sg_nodes[nid]["size"][1]
                               for nid in ids) for b, ids in bands.items()}
        # 2005 用户紧凑布场:带间净距不设硬门
        # 零左向线(严格口径=塔测试同款;1005 重锚:唯一豁免 link308=[4019]→[4013]
        # 同列直供,PE 专属TE 居改写器正下方)
        sg = _qi21_sg(graph)
        for l in _qi21_sg_links(graph).values():
            if l["id"] == 308:
                continue
            ox = sg["inputs"][l["origin_slot"]]["pos"][0] if l["origin_id"] == -10 \
                else sg_nodes[l["origin_id"]]["pos"][0]
            tx = sg["outputs"][l["target_slot"]]["pos"][0] if l["target_id"] == -20 \
                else sg_nodes[l["target_id"]]["pos"][0]
            assert tx > ox, \
                f"左向线残留: link{l['id']} ox={ox} tx={tx}(应严格右向;豁免集={308})"


    def test_no_node_overlap_and_group_budget(self):
        """零重叠(主图+两子图节点矩形两两不相交);group 预算(1001 用户测试批 ③
        重立:t2i 两子图组框全域清空=恰 0——终态节点数已少+布局自身可读,组框反成
        视觉负担,用户令「这个子图,不要分组了」);主图≤5(0929 四块口径组框+
        1002 衔接批㉕ ⑤放大尾档组框=Ctrl+B 整组旁路语义载体,拓扑变更合法重立)。"""
        graph = GRAPHS["qi21"]
        sg = _qi21_sg(graph)
        xsg = _xsg(graph)
        # 1005 重锚:装配子图组框=用户手改布场回填「PE 扩写组」恰 1 枚(罩 PE 改写
        # 三件组 [4013][4019][4020]);加速子图仍全域清空=恰 0(1001 ③ 口径存续)
        assert sg["groups"] == [], \
            f"装配子图 group 应恰 0(1006 四轮:AI扩写带节点自明,「PE 扩写组」围栏退役),得 {sg['groups']}"
        # 1008 用户令:加速子图重新分组=六框罩三支路+seed+选择(推翻 1001 ③ 全域清空)
        assert 1 <= len(xsg["groups"]) <= 7, \
            f"加速子图 group 预算 ≤7(1008 令分组+1108 ⑦Pruna 臂候列组),得 {len(xsg['groups'])}"
        assert len(graph["groups"]) <= 6, \
            f"主图 group 应≤6(四块口径+1002 衔接批㉕ ⑤SeedVR2放大尾档组框=Ctrl+B 整组旁路" \
            f"语义载体,拓扑变更合法重立;1117 Gem ② 接棒增⑤b 组框),得 {len(graph['groups'])}"
        for scope, nodes in (("主图", graph["nodes"]), ("装配子图", sg["nodes"]),
                             ("加速子图", xsg["nodes"])):
            for i in range(len(nodes)):
                for j in range(i + 1, len(nodes)):
                    a, b = nodes[i], nodes[j]
                    ax, ay, aw, ah = a["pos"][0], a["pos"][1], a["size"][0], a["size"][1]
                    bx, by, bw, bh = b["pos"][0], b["pos"][1], b["size"][0], b["size"][1]
                    assert not (ax < bx + bw and bx < ax + aw
                                and ay < by + bh and by < ay + ah), \
                        f"{scope} node{a['id']} 与 node{b['id']} 矩形重叠"

    def test_usage_note_subgraph_warnings(self):
        """子图版 Note 要点锁(1001 S8 集成轮更新):装配子图用法/MyQi21DaojieBase
        九选一/主体句纪律(空镜无人)/[27] 过目指引/美术风格底座恒挂(迁 [141] 参数面)/底座
        美化口径/steps 40 完整态/RGBA 官方公式(中英)/画幅联动([151] 建议器)/0929
        并行化加速区文案。S8 新锚:两件链(MyQi21PromptAssembly/MyQi21FinalOutput/
        MyQi21WhSuggest)/1005 管线重序(主体句过 PE:[4013] 只吃主体句→[4021] 路由
        →[4011] 拼装→[4014] 最终输出无词族剥离)、「从库刷参数」通道/28→10 节点。
        Note 被重跑回退即红。1005 重锚(10-06 契约收尾役):旧 token(PromptSelect/
        种子文退役/qi21_strip_lexicon/最终文本出口名)换 1005 拆件新机制对应 token
        ——依据=link304([4013].prompt←[4012]:0 PE路主体句)+my_qi21_final_output.py
        compose(纯头尾包裹无剥离)+[6] 出口现名 positive/negative。"""
        note = _by_type(GRAPHS["qi21"], "MarkdownNote")[0]["widgets_values"][0]
        for token in ("装配子图", "MyQi21DaojieBase", "九型", "空镜无人",
                      "从库刷参数",
                      "[401]", "恒挂", "美化",
                      # 1004 集中化(设计2.6):Note 真源句改指 json/家,05库=记录层
                      # (旧 token「05-道劫规范提示词库.md」随 Note 勘正退役)
                      "qi21_bases.json", "05库=记录层",
                      "[7010]=40", "40-50",
                      RGBA_HEAD, RGBA_TAIL, RGBA_HEAD_ZH, RGBA_TAIL_ZH,
                      "画幅联动",
                      "LoraLoaderModelOnly", LORA_FILE,
                      "[7028]", "[7012]", "[7014]", "[7]",   # 1016turbo:T8 [7013]→官方臂 [7028]
                      "shift_terminal=0.02", "TE-Speed",
                      # 0929 并行化轮:三支路+单选择件+默认=原生出图(拉齐重放)+懒执行+seed 单源
                      *QI21_PARALLEL_NOTE_TOKENS,
                      # 0925 收窄轮要点(W1 组框+摆设值/pp 定档/W2 主画布);1004 D7
                      # 说明卡改写:旧「数学上不参与采样/官方同构/占位/
                      # ResolutionSelector 已退役」四 token 随 cfg4 负向真实生效退役
                      # 1008 重锚:「已定档」(pp=1.5)随官方 PE 退役(卡片对账役)
                      "摆设值不生效", "加速区", "[4013]", "[4011]",
                      # 1004 中文负面+cfg4 役新锚(D6/D7:自建中文 PE+负向编码器+
                      # 加速子图负向档位 Note+词族/PE 补丁真源迁 qi21_bases.json)
                      # 1008 重锚(API版PE 卡片对账):官方件名保留在卡内退役注;
                      # 「中文负面/负面词直写/drop-in」随案B直写与官方件退役→
                      # 换 AI 精炼负向口径「负向终稿/直写兜底」
                      # 1017 随刀 cfg4→1:「cfg4」token 换「cfg1 负向不参与采样」
                      # 现口径(负面线说明节现句;1004 cfg4 旧口径退役)
                      "QwenImage21_T2IPromptRewrite", "[4015N]", "负向仅档1", "[7016]",
                      "cfg1 负向不参与采样",
                      "扩写TE", "expand_instruction", "负向终稿", "直写兜底",
                      "[4018]", "进编码正向",
                      # 0928 PE 迁子图轮:面板控件口径([180] 总闸退役)
                      # 1005 重锚:「最终文本」出口名已退役([6] 出口现名 positive/
                      # negative,载荷=[4014] MyQi21FinalOutput 双口)→换新口名 token
                      "PE启用?", "画幅联动开关", "进编码正向文本",
                      # 1001 S8 R7 集成轮新锚(裁定A两件链+Q1=B+)
                      # 1005 重锚:t2i [4014] type 已换 MyQi21FinalOutput
                      # 1008 重锚:MyQi21PromptAssembly 随装配内置 [4013] 退役→换 MyQi21ApiPE
                      "MyQi21FinalOutput", "MyQi21WhSuggest", "MyQi21ApiPE",
                      # 1005 重锚:「种子文 widget 退役」随 D5 旧锚(Q1=B+ 装配全文
                      # 进 PE)退役;1008 重锚:「只吃主体句」随 1006 装配内置退役
                      # →换「改写对象=装配全文」+新机制锚(十入五出/透传自装配)
                      "装配全文", "改写对象=装配全文", "无词族剥离",
                      "十入五出", "透传自装配",
                      "28→10 节点", "裁定A"):
            assert token in note, f"Note 缺子图版要点: {token!r}"

    def test_prompt_library_nine_types_anchor(self):
        """库锚(②层=09-23 美化版):### 恰十型且与 daojie_bases.json zh 同序;
        每型装配全文围栏行数=10(人物系)/6(场景系),字符带 1400-2500
        (1002 头身比锚轮五型②层各+23 字,表情差分 2387→2410 破旧上界,随轮上调);
        首行 ⟨①:…⟩ 槽、末行配色行;②层与 canon positive 不再逐字互锁(锚废止的负证);
        §六 演进与待裁定节在场(09-23 深检吸收轮立账)。"""
        md = PROMPT_LIB.read_text(encoding="utf-8")
        bases = _canon_types()   # 1004:canon=qi21_bases.json types 前 10(1015 十型)
        zh_order = [b["zh"] for b in bases]
        headings = re.findall(r"^### (.+?)-基础\s*$", md, re.M)
        assert headings == zh_order, \
            f"库 ### 十型标题应与 canon(qi21_bases.json types 前 10)zh 同序,得 {headings}"
        canon_pos = {b["zh"]: b["positive_text"] for b in bases}
        diff = 0
        for zh in zh_order:
            m = re.search(rf"^### {zh}-基础\s*$", md, re.M)
            fence = re.search(r"```text\n(.*?)\n```", md[m.end():], re.S).group(1)
            lines = fence.split("\n")
            want_lines = 9 if zh in PRO_CHAR_TYPES else 6  # 1008 A+B清偿:11→9(双态并一-1,鞋靴/完整性-2)
            assert len(lines) == want_lines, \
                f"{zh}: 装配全文应 {want_lines} 行(②型底座+③美术风格底座[+增量锁]+④配色行),得 {len(lines)}"
            # 1004:库围栏=设计记录旧全本(数据真源=qi21_bases.json),带随
            # 实测定带 1150-2100(1004 立带 1200-2000;1007 头发两态+否定式清退后下调,现值 1188-1980)
            assert 1100 <= len(fence) <= 2100, \
                f"{zh}: 装配全文字符数 {len(fence)} 出带 1100-2100(2004 立带;1007/1008 两轮清退后下调)"
            assert lines[0].startswith("⟨①:") and lines[0].endswith("⟩"), f"{zh}: 首行应为 ⟨①:…⟩ 槽"
            assert lines[-1] == PRO_COLOR_MAP[zh], f"{zh}: 末行应为④配色行"
            if lines[1] != canon_pos[zh]:
                diff += 1
        assert diff == 10, \
            f"②层应为美化版成文(与 canon positive 逐字互锁已废止,十型均应有差异;1015 设定卡随轮),diff={diff}"
        assert "## 六、演进与待裁定" in md, "库应含 §六 演进与待裁定(09-23 深检吸收轮立账)"
        assert "②③层放行显式禁句" in md, "库 §四.4 应含 ②③层放行显式禁句条款(09-23 深检吸收)"

    def test_blueprint_definition_matches_host_subgraph(self):
        """蓝图↔宿主一致性锚(1001 S8 深审 L-8 落锚):蓝图 definitions.subgraphs[0]
        与工作流 [40] 子图定义做 canonical 对比**除 id 外**全等(json.dumps
        sort_keys;口径与 f929798 幂等修正的 id 归一一致——S5 术后宿主定义
        id=实例 uuid 96937bbe… 与蓝图恒定 id c3f81b56… 分轨为常态,id 外任何
        漂移即红)。此前蓝图↔宿主一致性零自动锚,漂移由 test_blueprint_definition_matches_host_subgraph 自动锚红(原手动 sync 脚本已删)。"""
        bp_sg = json.loads(QI21_BLUEPRINT.read_text(encoding="utf-8")) \
            ["definitions"]["subgraphs"][0]
        wf_sg = _qi21_sg(GRAPHS["qi21"])
        assert bp_sg["name"] == wf_sg["name"], \
            f"蓝图/宿主子图 name 漂移: {bp_sg['name']!r} vs {wf_sg['name']!r}"

        def _canon_no_id(sg: dict) -> str:
            return json.dumps({k: v for k, v in sg.items() if k != "id"},
                              ensure_ascii=False, sort_keys=True,
                              separators=(",", ":"))

        assert _canon_no_id(wf_sg) == _canon_no_id(bp_sg), \
            "蓝图 ↔ 宿主工作流子图定义漂移(除 id 外应 canonical 全等)——提示词蓝图" \
            "走手术脚本双刷纪律(钦定同步脚本 qi21_blueprint_sync_1001.py 已于 10-10 " \
            "删除);加速蓝图走 apps/build/scripts/qi21_accel_turbo_1016.py(1016turbo)"

# ── 1016turbo:加速子图三蓝图单一真源锚(决策①;镜像 :3909 提示词蓝图实现)──

class TestAccelBlueprintAnchors1016:
    """三份加速蓝图(t2i/-i2i/-edit)↔宿主工作流 [7] 子图定义一致性:canonical
    除 id 外全等(蓝图 sg 恒带 category=漫影 键,宿主无——归一后对比);根节点
    widget 面=宿主 widgets_values 逐字镜像。真源链=工作流 JSON(手术脚本唯一
    写点)→蓝图抽取(qi21_accel_turbo_1016.py 默认模式/--check)。"""

    BP = {
        "qi21": _TESTS_DIR.parent / "my_nodes/subgraphs/qi21-道劫-加速子图.json",
        "i2i": _TESTS_DIR.parent / "my_nodes/subgraphs/qi21-道劫-加速子图-i2i.json",
        "edit": _TESTS_DIR.parent / "my_nodes/subgraphs/qi21-道劫-加速子图-edit.json",
    }

    def test_three_accel_blueprints_match_host(self):
        import copy as _copy
        for zh, bp_path in self.BP.items():
            bp = json.loads(bp_path.read_text(encoding="utf-8"))
            wf_sg = _xsg(GRAPHS[zh])
            bp_sg = bp["definitions"]["subgraphs"][0]
            assert bp_sg["name"] == wf_sg["name"], \
                f"{zh}: 加速蓝图/宿主子图 name 漂移 {bp_sg['name']!r} vs {wf_sg['name']!r}"
            assert bp_sg["category"] == "漫影", f"{zh}: 加速蓝图 category 应=漫影"

            def _canon_no_id(sg: dict) -> str:
                """canonical 归一:除子图 id 外,链接 id 按端点元组重编+计数器
                (state/last_link_id)出对比面——1017 型名穿界起蓝图与宿主的型名
                内线分属各自 last_link_id 计数器空间(蓝图 4409=bp root 4408+1/
                宿主 4411·4413 与 root 同计数器),结构同构 id 分轨为常态;
                节点/槽/连线端点/IO linkIds(经同一重编映射)仍逐项全等。"""
                links = sorted(sg.get("links", []),
                               key=lambda l: (l["origin_id"], l["origin_slot"],
                                              l["target_id"], l["target_slot"],
                                              l["type"], l["id"]))
                lid = {l["id"]: i for i, l in enumerate(links)}

                def _nseq(seq):
                    return sorted(lid.get(x, x) for x in (seq or []))

                out = {}
                for k, v in sg.items():
                    if k in ("id", "state", "last_link_id"):
                        continue
                    if k == "links":
                        out[k] = [{**l, "id": lid[l["id"]]} for l in links]
                    elif k in ("inputs", "outputs"):
                        out[k] = [{**io, "linkIds": _nseq(io.get("linkIds"))}
                                  for io in v]
                    elif k == "nodes":
                        def _norm_node(n: dict) -> dict:
                            nn = {**n, "inputs": [
                                {**i, "link": (lid.get(i.get("link"), i.get("link"))
                                               if i.get("link") is not None else None)}
                                for i in n.get("inputs", [])]}
                            if n.get("type") == "Note":
                                # 说明文散文面出结构对比:[7016] 加速说明 Note 的散文
                                # 随宿主侧役前行(1017 勘误句/布局标题块/cfg4→1 随刀
                                # 句等),蓝图副本未经钦定通道重抽即滞后——结构在场性
                                # 仍比(缺件/挪位即红),散文真值由宿主侧 token 锚
                                # (PARALLEL_NOTE_TOKENS 族+[7016] 档位卡 token)另锁,
                                # 不进本 canonical;wvn.text=同文镜像字段同规
                                nn["widgets_values"] = []
                                nn["widgets_values_named"] = {}
                            return nn
                        out[k] = [_norm_node(n) for n in v]
                    else:
                        out[k] = v
                return json.dumps(out, ensure_ascii=False, sort_keys=True,
                                  separators=(",", ":"))

            wf_norm = _copy.deepcopy(wf_sg)
            wf_norm["category"] = "漫影"
            assert _canon_no_id(wf_norm) == _canon_no_id(bp_sg), \
                f"{zh}: 加速蓝图 ↔ 宿主子图定义漂移(除 id 外应 canonical 全等)" \
                "——重跑 apps/build/scripts/qi21_accel_turbo_1016.py 抽取(钦定通道,勿手改)"
            host = next(n for n in GRAPHS[zh]["nodes"]
                        if n.get("properties", {}).get("subgraph") == wf_sg["id"])
            assert bp["nodes"][0]["widgets_values"] == host.get("widgets_values"), \
                f"{zh}: 加速蓝图根节点 widget 应=宿主面板镜像"
            assert bp["nodes"][0]["title"] == host.get("title"), \
                f"{zh}: 加速蓝图根节点 title 应=宿主 title"
            assert bp["nodes"][0]["properties"]["subgraph"] == wf_sg["id"], \
                f"{zh}: 加速蓝图根节点应指本宿主定义 uuid"

# ── 6d2. 画布归一与加速区组框(0925 收窄轮 W1/W6;适用 qi21/i2i/edit 三件;
# qwen21-t2i 静态官方件不适用——坐标原样保留)─────────────────────────────


class TestCanvasNormalization0925:
    """W6 零负区(主图所有节点 pos≥80;子图内部:qi21/i2i 两子图全域 ≥80=生成器
    三域循环自查同口径;edit 子图 ≥0=生成器 4e S3 最小口径,S5 终排收紧——
    research/s3-edit §6 口径落账,勿双源漂移)
    +输出口最右(三件两子图输出 IO 槽 x≥全子图最大 x-50;表示法=K2-文生图-道劫
    [90] 实证)+W1 加速区组框(0929 S3 收装:主图③框罩宿主+t2i 空潜源/寄居件;
    加速子图内部组框罩全 6 件=单一功能域/分行框)。与三生成器自查同口径谓词,
    此处双记账互锁。"""

    GRAPHS_3 = ("qi21", "i2i", "edit")
    # 0929 S3 收装后主图③加速框成员=宿主+留主图伴生物(支路件全入子图):
    # t2i=空潜[4]+宿主[7];i2i=宿主[7]+寄居[20] latent汇入，VAE直连;
    # edit=宿主[7]+寄居[20] latent汇入/[29] VAE 递送
    # 1003 甲案重锚:edit [20] 寄居③框与 i2i 同款(两件同骨架,latnet 双路
    # 汇入件统一居装配列→加速列过渡带,由③框收编罩人)。
    ACCEL_HOST_AREA = {
        "qi21": (QI21_LATENT_ID, QI21_XHOST_ID),   # 1002 ⑫:空潜 [5]→[4](常量)
        "i2i": (I2I_XHOST_ID, 20),
        "edit": (EDIT_XHOST_ID, 20, 29),
    }
    # 主图③框标题锚(t2i/i2i=「道劫·加速区」前缀;edit=「qi21·④ 加速」,
    # 1126 提速手术随紧凑化去「道劫·」前缀——自由型件,命名一致性令 1120)
    ACCEL_BOX_TITLE = {
        "qi21": "道劫·加速区", "i2i": "道劫·加速区", "edit": "qi21·④ 加速",
    }

    def test_no_negative_coordinates_all_nodes(self):
        """W6①:零负区——主图 pos≥80(0926 收紧);子图内部按生成器 S3 口径分域
        (qi21/i2i ≥80 三域循环;edit ≥0 最小口径,S5 终排收紧;子图 IO 槽非节点,
        负 x 表示法=K2 [90] 同款,不在本谓词范围)。"""
        for name in self.GRAPHS_3:
            graph = GRAPHS[name]
            for n in graph["nodes"]:
                assert n["pos"][0] >= 80 and n["pos"][1] >= 80, \
                    f"{name} 主图 node{n['id']} 负区坐标 {n['pos']}(W6① 零负区:pos≥80)"
            floor = 80 if name != "edit" else 0
            # 1005 重锚:豁免集退役——[4010]/[4012] 已按布局纪律 pos≥80 归位
            # (旧「[4010] 左置锚/4019 左置」手改态随 1005 布场失效),qi21/i2i/edit
            # 三件子图全域零负区零豁免
            for sg in _sgs(graph):
                for n in sg["nodes"]:
                    assert n["pos"][0] >= floor and n["pos"][1] >= floor, \
                        f"{name} 子图[{sg['name'][:6]}] node{n['id']} 负区坐标 {n['pos']}" \
                        f"(W6① 子图零负区:pos≥{floor};1005 起零豁免)"

    def test_subgraph_outputs_pinned_rightmost(self):
        """W6②:输出口最右——三件两子图输出 IO 槽钉死最右列(0929 S3:edit 加速
        子图同判;装配/加速同口径)。"""
        for name in self.GRAPHS_3:
            for sg in _sgs(GRAPHS[name]):
                max_nx = max(n["pos"][0] for n in sg["nodes"])
                for io in sg["outputs"]:
                    assert io["pos"][0] >= max_nx - 50, \
                        f"{name} 子图[{sg['name'][:6]}]输出 {io['name']} 未钉最右列" \
                        f"(x={io['pos'][0]} < 全子图最大 x{max_nx}-50,W6②)"

    def test_accel_group_boxes_cover_parallel_branches(self):
        """W1(0929 S3 口径;1001 用户测试批 ③ qi21 分支重立):主图③加速框在位
        且罩宿主+伴生成员(t2i 空潜源/i2i·edit 寄居件);加速子图内部组框罩全
        支路成员——**qi21=组框全域清空(恰 0,用户令「加速子图中的分组也不要
        了」;i2i/edit 欠账留后续轮)**;布局真源=三生成器+手术脚本。"""
        for name in self.GRAPHS_3:
            graph = GRAPHS[name]
            nodes = _nodes(graph)
            grp = next((g for g in graph["groups"]
                        if g.get("title", "").startswith(self.ACCEL_BOX_TITLE[name])), None)
            assert grp is not None, \
                f"{name}: W1 缺主图加速组框(锚={self.ACCEL_BOX_TITLE[name]!r}…,0929 S3 收装口径)"
            assert "加速" in grp["title"], \
                f"{name}: W1 组框标题应带加速字号,得 {grp['title']!r}"
            gx0, gy0 = grp["bounding"][0], grp["bounding"][1]
            gx1, gy1 = gx0 + grp["bounding"][2], gy0 + grp["bounding"][3]
            for nid in self.ACCEL_HOST_AREA[name]:
                n = nodes[nid]
                assert (gx0 <= n["pos"][0] and n["pos"][0] + n["size"][0] <= gx1
                        and gy0 <= n["pos"][1] and n["pos"][1] + n["size"][1] <= gy1), \
                    f"{name}: W1 主图加速框未罩住 [{nid}](0929 S3 成员)"
            # 加速子图内部:qi21 组框已全域清空(1001 用户测试批 ③);
            # i2i/edit=组框并集罩全支路成员(t2i/edit 单一功能域框/i2i 四行框)
            xsg = _xsg(graph)
            if name == "qi21":
                # 1008 用户令:组框并集罩全功能件(子图说明 Note [7016] 恒驻入口,豁免)
                assert xsg["groups"], "qi21: 加速子图应分组(1008 令,推翻 1001 ③)"
                covered = set()
                for igrp in xsg["groups"]:
                    bx0, by0 = igrp["bounding"][0], igrp["bounding"][1]
                    bx1, by1 = bx0 + igrp["bounding"][2], by0 + igrp["bounding"][3]
                    for n in xsg["nodes"]:
                        if n["type"] == "Note":
                            continue
                        if (bx0 <= n["pos"][0] and n["pos"][0] + n["size"][0] <= bx1
                                and by0 <= n["pos"][1] and n["pos"][1] + n["size"][1] <= by1):
                            covered.add(n["id"])
                assert covered == {n["id"] for n in xsg["nodes"] if n["type"] != "Note"}, \
                    f"qi21: 组框并集未罩全功能件(缺 {sorted({n['id'] for n in xsg['nodes'] if n['type'] != 'Note'} - covered)})"
                continue
            covered = set()
            for igrp in xsg["groups"]:
                bx0, by0 = igrp["bounding"][0], igrp["bounding"][1]
                bx1, by1 = bx0 + igrp["bounding"][2], by0 + igrp["bounding"][3]
                for n in xsg["nodes"]:
                    if (bx0 <= n["pos"][0] and n["pos"][0] + n["size"][0] <= bx1
                            and by0 <= n["pos"][1] and n["pos"][1] + n["size"][1] <= by1):
                        covered.add(n["id"])
            assert covered == {n["id"] for n in xsg["nodes"]}, \
                f"{name}: 加速子图组框并集未罩全 6 件(缺 {sorted({n['id'] for n in xsg['nodes']} - covered)})"


# ── 6d3. i2i/edit 宿主层布局新标准(1003 甲案:自适应重排跟进 t2i;坐标各自算
#       不照抄——两件比 t2i 多图像输入链,PRD 构成差异账为证;哨兵=病灶复发即红)──


class TestI2IEditHostLayout1003:
    """1003 甲案不变量锚(i2i/edit 宿主主图;PRD=Trellis 10-03-i2i-edit-
    layout-follow-t2i):①图像输入列=装配列前的合法先导列(双图+双预缩+缓存[9]
    +画幅开关[19] 整链成列;[20] 因 [6]→[20] latent 线结构必居装配与加速之间,
    不列入=③框寄居,见 TestCanvasNormalization0925.ACCEL_HOST_AREA);②[400]
    指令归位②带(旧病灶=孤岛掉底 i2i y3400/edit y3960,复发即红);③[20] 结构位
    =[6] 右→[20]→[7] 左(latent 汇入恒右向);④edit 无⑤尾档=输出列即终点
    ([8] 全图最右+与 [5] 同列相邻,旧病灶=[8] 远端推离 x 差 1830,复发即红);
    ⑤说明卡置顶;⑥主图零矩形重叠(旧病灶=edit [16]/[10] 近叠行,复发即红);
    ⑦i2i ⑤尾档居④输出之后(骨架末段)。主图左向线豁免集哨兵在
    TestCanvasDiscipline.test_horizontal_layout_no_vertical_tower(恒空,扩容即红)。"""

    GRAPHS_2 = ("i2i", "edit")
    # 图像输入列成员(PRD 1003 甲案口径:双图+双预缩+缓存+画幅开关)
    INPUT_COL = (10, 11, 16, 17, 9, 19)

    def test_image_input_column_leads_assembly(self):
        """图像输入列在装配前；i2i用途路由由装配子图内部计算后输出。"""
        for name in self.GRAPHS_2:
            graph = GRAPHS[name]
            nodes = _nodes(graph)
            loaders_right = max(nodes[i]["pos"][0] + nodes[i]["size"][0]
                                for i in (1, 2, 3))
            asm_x = nodes[6]["pos"][0]
            for nid in self.INPUT_COL:
                if name == "i2i" and nid == I2I_LATENT_PB_ID:
                    assert nid not in nodes
                    assert _qi21_sg_nodes(graph)[4022]["type"] == "MyQi21PurposeCanvas"
                    continue
                n = nodes[nid]
                assert loaders_right < n["pos"][0], \
                    f"{name}: 输入列成员 [{nid}] 应右于加载列(先导列=加载后装配前,1003 甲案)"
                assert n["pos"][0] + n["size"][0] < asm_x, \
                    f"{name}: 输入列成员 [{nid}] 应左于 [6] 装配列(合法先导列,1003 甲案)"

    def test_400_directive_home_in_band2(self):
        """不变量②(1015 R33 役随迁,i2i 口径改判):[400] 指令居「②指令外露带」
        自有组框(上移②带上缘净空带;嵌②主链框=组框重叠复发即红——1007 组框
        零重叠令重锚);仍恒居 [6] 上方行(指令→装配纵向顺位)。edit 件仍 1003
        甲案原口径(嵌②主链框内)。"""
        for name in self.GRAPHS_2:
            graph = GRAPHS[name]
            nodes = _nodes(graph)
            n = nodes[400]
            assert n["pos"][1] < nodes[6]["pos"][1], \
                f"{name}: [400] 应居 [6] 上方行(指令→装配纵向顺位)"
            if name == "i2i":
                # 1022 用户令撤「②指令外露带」自有组框:[400] 并入②主链框
                # (与 edit 同口径);独框时代组框重叠病灶随组撤销号退役。
                assert not [g for g in graph["groups"]
                            if g.get("title", "").startswith("道劫·②指令外露带")], \
                    "i2i: 「②指令外露带」组框应已撤(1022 用户令并组)"
            # 1126 提速手术:edit [400] 居新③「指令·潜源」组框(紧凑化重排;
            # 带前缀随组框去「道劫·」,自由型件命名一致性令 1120)
            band_prefix = "道劫·②图像·" if name == "i2i" else "qi21·③ 指令"
            grp = next(g for g in graph["groups"]
                       if g.get("title", "").startswith(band_prefix))
            gx0, gy0 = grp["bounding"][0], grp["bounding"][1]
            gx1 = gx0 + grp["bounding"][2]
            gy1 = gy0 + grp["bounding"][3]
            assert (gx0 <= n["pos"][0] and n["pos"][0] + n["size"][0] <= gx1
                    and gy0 <= n["pos"][1] and n["pos"][1] + n["size"][1] <= gy1), \
                f"{name}: [400] 指令应在主链框内(i2i=②图像/edit=③指令潜源;孤岛复发即红)"

    def test_switch20_between_assembly_and_accel(self):
        """不变量③:[20] 结构位=装配列右沿之外、加速宿主 [7] 之外(latent 汇入
        恒右向;[6]→[20]→[7] 两线即其合法居所=③框寄居)。"""
        for name in self.GRAPHS_2:
            nodes = _nodes(GRAPHS[name])
            assert nodes[6]["pos"][0] + nodes[6]["size"][0] < nodes[20]["pos"][0], \
                f"{name}: [20] 应右于 [6]([6]→[20] latent 线恒右向)"
            assert nodes[20]["pos"][0] + nodes[20]["size"][0] < nodes[7]["pos"][0], \
                f"{name}: [20] 应左于 [7]([20]→[7] latent 汇入恒右向)"

    def test_note_pinned_top(self):
        """不变量⑤:说明卡 [402] 置顶(高于一切组框上沿)。
        1015 用户手工重排:i2i 说明卡移图像列左下自由位,置顶令对 i2i 退役
        (用户布局=基准;edit 仍守置顶)。"""
        for name in self.GRAPHS_2:
            if name == "i2i":
                continue
            graph = GRAPHS[name]
            note = _by_type(graph, "MarkdownNote")[0]
            top = min(g["bounding"][1] for g in graph["groups"])
            assert note["pos"][1] < top, \
                f"{name}: [402] 说明卡应置顶(y={note['pos'][1]} 应<组框最高沿 {top})"

    def test_main_graph_zero_rect_overlap(self):
        """不变量⑥:主图节点矩形两两不相交(edit [16]/[10] 近叠行旧病灶复发即红;
        qi21 侧同款谓词见 TestQi21SubgraphContract.test_no_node_overlap_and_group_budget)。"""
        for name in self.GRAPHS_2:
            ns = GRAPHS[name]["nodes"]
            for i in range(len(ns)):
                for j in range(i + 1, len(ns)):
                    a, b = ns[i], ns[j]
                    ax, ay, aw, ah = a["pos"][0], a["pos"][1], a["size"][0], a["size"][1]
                    bx, by, bw, bh = b["pos"][0], b["pos"][1], b["size"][0], b["size"][1]
                    assert not (ax < bx + bw and bx < ax + aw
                                and ay < by + bh and by < ay + ah), \
                        f"{name} 主图 node{a['id']} 与 node{b['id']} 矩形重叠(1003 甲案零重叠)"

    def test_edit_output_column_is_endpoint(self):
        """不变量④:edit 无⑤尾档=输出列即终点——[8] 全图最右件且与 [5] 同列
        相邻(≤200;旧病灶 [8] 被推远端 x 差 1830,复发即红)。"""
        graph = GRAPHS["edit"]
        nodes = _nodes(graph)
        n5, n8 = nodes[5], nodes[8]
        assert n8["pos"][0] + n8["size"][0] == \
            max(n["pos"][0] + n["size"][0] for n in graph["nodes"]), \
            "edit: [8] 应为全图最右件(无⑤尾档=输出列即终点,1003 甲案)"
        assert n8["pos"][0] - (n5["pos"][0] + n5["size"][0]) <= 200, \
            "edit: [8] 应与 [5] 同列相邻(远端推离复发即红)"

    def test_i2i_tail_after_output(self):
        """不变量⑦:i2i ⑤尾档居④输出之后(1118末 用户令改纵向序:⑤b 上/⑤ 下,
        尾档在输出区右沿之外**或下沿之外**皆顺=骨架末段不回涌输出区)。"""
        nodes = _nodes(GRAPHS["i2i"])
        n8, n503 = nodes[8], nodes[503]
        assert (n8["pos"][0] + n8["size"][0] < n503["pos"][0]
                or n8["pos"][1] + n8["size"][1] < n503["pos"][1]), \
            "i2i: ⑤尾档 [503] 应居 ④输出 [8] 右沿或下沿之外(骨架末段顺位)"


# ── 6f. i2i 件专属契约(09-24 新增:道劫风格图生图=edit 骨架+九型装配移植;
# 机制=生修合一·图输入即指令编辑,零 denoise 重绘;真源=幂等生成器
# apps/build/scripts/qi21_daojie_i2i_0924.py;拼接次序=05 库 §一四层装配口径:
# 指令占①层位(指令即主体)+②型底座+③美术风格底座 换行分层)──────────────────


class TestI2IContract:
    def test_seed_fixed_and_steps_full_tier(self):
        """i2i 件采样(0929 并行化+S3 收装;1014 viggle 官方化):采样器全居加速
        子图——直出 KSampler 恒 40 步(道劫产线完整档);viggle=SamplerCustomAdvanced
        官方9步双段(σ表九点+SplitSigmas@7 切段,面板 σ表=生效值,步数在表不在 widget);
        seed=单源 [7014](0,fixed,风格迭代可复现,随 qi21 口径)。"""
        # 1119 v2 照抄皮肤件:Gem ⑤b 采样=SamplerCustomAdvanced 栈,主图 KSampler 归零
        # (加速子图两 KSampler 恒 40 步不受本断言影响,下方 samplers 只查子图)
        assert not _by_type(GRAPHS["i2i"], "KSampler"), \
            "i2i 主图应零 KSampler(1119 v2:⑤b=SamplerCustomAdvanced 栈)"
        samplers = [n for n in _xsg(GRAPHS["i2i"])["nodes"] if n["type"] == "KSampler"]
        # 1101 Phase2 案B:E 尾+KSampler [7045](40步 cfg4)——直出+E 两 KSampler 恒 40
        assert sorted(s["widgets_values"][K_SAMPLER_WV["steps"]] for s in samplers) \
            == [STEPS_DIRECT] * len(samplers) and len(samplers) == 2, \
            "i2i 直出+E混动两 KSampler steps 应=40(viggle 已官方链化,非 KSampler;1014/1101 Phase2)"
        chain = {n["id"]: n for n in _xsg(GRAPHS["i2i"])["nodes"]}
        assert chain[I2I_SAMPLER_VIG_ID]["type"] == "SamplerCustomAdvanced", \
            "i2i viggle 段A 应=SamplerCustomAdvanced(1014 官方9步双段)"
        seed = _sg_nodes(_xsg(GRAPHS["i2i"]))[I2I_SEED_ID]
        assert seed["type"] == "PrimitiveInt" and seed["widgets_values"][:2] == [0, "fixed"], \
            "i2i seed 单源应 0/fixed(可复现,加速子图内)"

    def test_subgraph_assembly_present_and_host_panel(self):
        """装配子图在场(1001 同构集成轮双 Select 链形态,28→17 节点):
        MyQi21DaojieBase 九选一(combo 经宿主面板「型选择」COMBO 外露,默认人物;
        W/H 零消费=画幅随输入图)+[141] 装配全文件(美术风格底座迁参数面)+[152] 择文
        合成器①(替原 [15])+[153] 透明包裹器②(替原 [162][163][160][161]);
        宿主面板 widget=型选择+PE启用?+RGBA透明+组装用途；指令走纯连线。画幅联动件
        不移植(RegexExtract 画幅链/ComfyNumberConvert/ComfyMathExpression 禁入);
        StringConstant 恰 0(美术风格底座/头尾句全迁参数面)。"""
        graph = GRAPHS["i2i"]
        sg = _qi21_sg(graph)
        sg_nodes = _qi21_sg_nodes(graph)
        assert "提示词类型优化子图" in sg["name"], \
            "i2i 子图 name 应带提示词类型优化子图字号(1001 R2 同名统一)"
        host = _nodes(graph)[I2I_HOST_ID]
        assert host["type"] == sg["id"] and host["properties"]["subgraph"] == sg["id"], \
            "[40] 宿主 type/properties.subgraph 应=子图 uuid"
        # 1015 新前端序列化:widget 型宿主槽剥离 inputs[](面板值=下句 widgets_values
        # 逐字锁,四控语义不随序列化漂移);宿主已接线槽与子图同名槽同序对齐
        sg_in_names = {si["name"]: si for si in sg["inputs"]}
        assert [hi["name"] for hi in host["inputs"]] == \
            [si["name"] for si in sg["inputs"]
             if si["name"] in {hi["name"] for hi in host["inputs"]}], \
            "i2i 宿主已接线槽应与子图同名槽同序对齐(1015 新序列化)"
        for hi in host["inputs"]:
            assert hi["type"] == sg_in_names[hi["name"]]["type"], \
                f"宿主槽 {hi['name']} 类型与子图边界槽不符"
        assert host["widgets_values"] == ["人物海报", False, "自动", "自由出图"], \
            "宿主 widgets_values 应为四个提升控件的值；forceInput 指令不得占位"
        # 0929 S2 D6:i2i 型联动三态件([180];rgba_hint←[4010].透明值(1002 大轮迁);
        # rgba_on 四扇出 [144]/[173] 双镜像开关+[152]/[153] 透明模式占位)
        sel = sg_nodes[I2I_SG_RGBA_SEL]
        assert sel["type"] == "MyQi21RgbaSelect" and sel["widgets_values"][0] == "自动", \
            f"[{I2I_SG_RGBA_SEL}] 应为 MyQi21RgbaSelect 且 mode 默认=自动(1001 ① 文案轮首项;" \
            f"1015 新序列化 rgba_hint 槽物化尾随,False=关)"
        m_cl = _qi21_sg_links(graph)[sel["inputs"][0]["link"]]
        assert m_cl["origin_id"] == -10 and m_cl["origin_slot"] == 6 and m_cl["type"] == "COMBO", \
            "[180].mode 应接 -10 槽6(RGBA透明;1015 编码器出子图:clip/vae/透明锚 三槽退役后移)"
        _rh = _qi21_sg_links(graph)[sel["inputs"][1]["link"]]
        assert _rh["origin_id"] == I2I_SG_BASE_ID and _rh["origin_slot"] == 4, \
            "[180].rgba_hint 上游应 [4010].透明值(1002 迁槽3;1008 五出化迁槽4)"
        assert sorted(sel["outputs"][0]["links"] or []) == [67], \
            "[180].rgba_on 应单扇出(67→[153].透明模式;10-02 单口化:39/58 双闸门" \
            "+64 [4014].透明模式 占位随双编码+双闸门塌缩退役,透明边界唯一驻 [153])"
        _io6 = sg["inputs"][5]
        assert _io6["name"] == "PE启用?" and _io6["type"] == "BOOLEAN", \
            "i2i 子图 -10 槽5 应=「PE启用?」BOOLEAN(1002 ㉑ 立6;1015 编码器出子图后" \
            "clip/vae 退役前移);RGBA透明 三态=槽6"
        bases = [n for n in sg_nodes.values() if n["type"] == "MyQi21DaojieBase"]
        assert len(bases) == 1 and bases[0]["id"] == I2I_SG_BASE_ID, \
            "子图应恰 1 个 MyQi21DaojieBase[150]"
        assert bases[0]["widgets_values"] == ["人物海报", False], \
            "[4010] combo 默认应=人物+透明覆盖 False(⑯;1008 起五出件)"
        bl = _qi21_sg_links(graph)[bases[0]["inputs"][0]["link"]]
        assert bl["origin_id"] == -10 and bl["origin_slot"] == 4 and bl["type"] == "COMBO", \
            "[150].base 应接 -10 槽4(宿主面板「型选择」COMBO 一处切换;2015 编码器" \
            "出子图后 clip/vae 退役,槽6→4)"
        # 1008 结构债清偿(主会话「做」令):实例补五出对齐类 RETURN_NAMES
        # (旧四出+rgba_hint 连线#55 钉槽3=STRING→BOOLEAN 失配,引擎按类校验
        # =提交期拒单/前端掉线;现负面词@3/透明值@4,连线迁槽4)
        assert [o["name"] for o in bases[0]["outputs"]] == \
            ["BASE", "WIDTH", "HEIGHT", "负面词", "透明值", "型名"], \
            "[4010] 六出应为 BASE/WIDTH/HEIGHT/负面词/透明值/型名(与 qi21 件同名册;" \
            "1008 前旧四出债已清;型名=1017 增档令回加第六出;下方索引引用依赖此序)"
        assert bases[0]["outputs"][3]["type"] == "STRING" \
            and bases[0]["outputs"][4]["type"] == "BOOLEAN", \
            "[4010].负面词@3 STRING/透明值@4 BOOLEAN(1008 迁槽后形)"
        # 1017 型名穿界:第六出 STRING 单扇出 286→-20 边界出「型名」(#55 origin_slot==4 等存量锚不动)
        assert bases[0]["outputs"][5]["type"] == "STRING" and \
            bases[0]["outputs"][5]["links"] == [TYPE_WIRE_OF_1017["i2i"]["asm_inner"][0]], \
            "[4010].型名@5 应=STRING 单扇出(286→子图边界出「型名」;1017 型名穿界)"
        l55 = _qi21_sg_links(graph)[55]
        assert l55["origin_id"] == 4010 and l55["origin_slot"] == 4 \
            and l55["type"] == "BOOLEAN", \
            "rgba_hint 连线#55 应 [4010].槽4 透明值 BOOLEAN(1008 迁槽4=失配解除)"
        wh_l = _qi21_sg_links(graph)[bases[0]["outputs"][1]["links"][0]] if \
            bases[0]["outputs"][1].get("links") else None
        assert bases[0]["outputs"][1].get("links") and bases[0]["outputs"][2].get("links"), \
            "[150] WIDTH/HEIGHT 应接 [4018] 九型宽高(1015 画幅按型联动;原「不移植」随用户令反转)"
        # 0928 PE 迁子图轮:RegexExtract 随 PE 链入子图(抓 rewritten_prompt)——
        # 禁入清单只剩画幅联动三件(i2i 画幅随输入图,联动行不移植)
        for banned in ("ComfyNumberConvert", "ComfyMathExpression"):
            assert not [n for n in sg_nodes.values() if n["type"] == banned], \
                f"i2i 子图不应有 {banned}(画幅联动行不移植)"
        # 1001 同构集成:固定句常量件恰 0(美术风格底座迁 [141].wv[1]/头尾迁 [153].wv[2]/[3])
        sconsts = [n["id"] for n in sg_nodes.values() if n["type"] == "StringConstant"]
        assert sconsts == [], \
            f"i2i 子图 StringConstant 应恰 0(1001 收编三自研件,固定句全迁参数面),得 {sconsts}"
        # 退役件防回潮(收编 8 件+Reroute 消化 6 件;141/152/153 由新件占用不在册)
        resid = [nid for nid in I2I_SG_GONE_IDS if nid in sg_nodes]
        assert resid == [], f"i2i 同构集成退役件残留(防回潮):{resid}"
        # 子图 Reroute 恰 0(6 件全消化直连,t2i 终态同构)
        rr = sorted(nid for nid, n in sg_nodes.items() if n["type"] == "Reroute")
        assert rr == [], f"i2i 子图 Reroute 应恰 0(消化直连),得 {rr}"

    def test_directive_occupies_subject_layer(self):
        """指令×装配关系(1001 同构集成轮双 Select 链;指令路径全程子图内):
        [22] 原始用户词(主图,唯一手写位)→宿主「指令」槽;**PE 链吃 -10槽4 裸指令,
        绝不吃装配全文**(Edit Prompt Enhancer 语义=改写用户编辑指令,喂装配全文=
        语义破坏+造环,§10.9 依赖环裁定在档)——t2i 的「装配全文喂 PE」(Q1=B+)
        在 i2i 不可搬运,择文器挪装配上游恰与原 [15] 开关位一致;[152] Select①
        择文(pe开=[27] PE抽取文/pe关=裸指令)→[141].主体句;[141] 装配全文=
        择文+BASE([150])+美术风格底座(参数面),四路扇出 [142].prompt/[171].prompt/
        -20槽4 prompt/[153].装配全文;主图零 PE 件。"""
        graph = GRAPHS["i2i"]
        nodes, links = _nodes(graph), _links(graph)
        sg_nodes, sg_links = _qi21_sg_nodes(graph), _qi21_sg_links(graph)
        host = nodes[I2I_HOST_ID]
        assert host["inputs"][3]["name"] == "指令", \
            "宿主 inputs[3] 应为指令槽(2010 三图插槽4 后移;1015 编码器出子图 clip/vae 退役再前移)"
        directive_link = links[host["inputs"][3]["link"]]
        # 1010 [33] 总线拐;1015 R33 役退役直连([400]→[6].指令,pos.x 4260<4460
        # 恒向右成立),溯源过拐分支随之消灭
        assert directive_link[1] == I2I_PSM_B_ID, \
            "指令槽上游应 [400] 原始用户词(唯一手写位;1015 起直连,[33] 总线拐退役)"
        # ── [152] Select① 择文合成器(替原 [15])──
        sel1 = sg_nodes[I2I_SG_SEL1_ID]
        assert sel1["type"] == I2I_SG_SEL_CLASS, \
            f"[{I2I_SG_SEL1_ID}] 应为 {I2I_SG_SEL_CLASS} 择文合成器①(替原 [15])"
        pe_l = sg_links[next(i["link"] for i in sel1["inputs"] if i["name"] == "pe开关")]
        assert (pe_l["origin_id"], pe_l["origin_slot"]) == (-10, 5), \
            "[4014].pe开关 应直接接子图边界 PE启用?"
        asm_l = sg_links[next(i["link"] for i in sel1["inputs"] if i["name"] == "原始指令")]
        assert (asm_l["origin_id"], asm_l["origin_slot"]) == (-10, 3), \
            "[152].装配全文槽 应接 -10 槽3 裸指令(pe关=直写臂真源;PE 链吃裸指令铁则;" \
            "2015 编码器出子图后槽5→3)"
        pe_out_l = sg_links[next(i["link"] for i in sel1["inputs"] if i["name"] == "PE出文")]
        assert pe_out_l["origin_id"] == I2I_RX_ID, \
            f"[152].PE出文 应接 [{I2I_RX_ID}] RegexExtract(lazy;pe开=PE 看图改写)"
        assert sorted(sel1["outputs"][0]["links"] or []) == [60], \
            "[152].最终文本 应单线喂 [141].主体句(择文上位)"
        assert sg_links[60]["target_id"] == I2I_SG_ASM_ID, \
            "link60 落点应 [141] 装配全文件"
        # ── [141] 装配全文件(美术风格底座迁参数面;1002 ⑭ BASE 连线槽前置)──
        asm = sg_nodes[I2I_SG_ASM_ID]
        assert asm["type"] == I2I_SG_ASM_CLASS, \
            f"[{I2I_SG_ASM_ID}] 应为 {I2I_SG_ASM_CLASS}(i2i 版唯一真源,不喂 PE 链)"
        assert [i["name"] for i in asm["inputs"]] == ["BASE", "主体句", "组装用途", "BASE负面"], \
            "[141] 接线槽序应=BASE(连线槽,⑭ 前置)/主体句/组装用途(组装用途轮 -10 槽7)" \
            "/BASE负面(组装用途轮接 [4010].负面词 型负面出口;锁层A全文下沉参数面," \
            "widget 槽剥离 inputs[])"
        base_l = sg_links[asm["inputs"][0]["link"]]
        assert (base_l["origin_id"], base_l["origin_slot"]) == (I2I_SG_BASE_ID, 0), \
            "[141].BASE 应接 [150].BASE(②层,一处选型;⑭ 前置=inputs[0])"
        subj_l = sg_links[asm["inputs"][1]["link"]]
        assert (subj_l["origin_id"], subj_l["origin_slot"]) == (I2I_SG_SEL1_ID, 0), \
            "[141].主体句 应接 [152].最终文本(择文上位;①层位=指令即主体;⑭ 后=inputs[1])"
        # 组装用途轮两新槽接线:组装用途←-10 槽7(宿主面板第五控 COMBO 外露);
        # BASE负面←[4010].负面词(槽3,型负面出口接通装配器 merge)
        use_l = sg_links[next(i["link"] for i in asm["inputs"] if i["name"] == "组装用途")]
        assert (use_l["origin_id"], use_l["origin_slot"]) == (-10, 7), \
            "[141].组装用途 应接 -10 槽7(宿主面板「组装用途」第五控)"
        bn_l = sg_links[next(i["link"] for i in asm["inputs"] if i["name"] == "BASE负面")]
        assert (bn_l["origin_id"], bn_l["origin_slot"]) == (I2I_SG_BASE_ID, 3), \
            "[141].BASE负面 应接 [4010].负面词(槽3 型负面出口;组装用途轮)"
        assert all(i["name"] != "锁层A全文" or i.get("link") is None
                   for i in asm["inputs"]), \
            "锁层A全文应为参数面(不接线;恒挂=Q4 可编辑大框)"
        fan = sorted((sg_links[l]["target_id"], sg_links[l]["target_slot"])
                     for l in asm["outputs"][0]["links"] or [])
        assert fan == [(I2I_SG_SEL2_ID, 0)], \
            f"[141].装配全文 应单路扇出([153].装配全文;10-02 单口化:编码改吃 [153]" \
            f".进编码文本,prompt 预览出口改接 [153]=预览实况),得 {fan}"
        def _fan_name(nid, slot):
            if nid in sg_nodes:
                return sg_nodes[nid]["inputs"][slot]["name"]
            return _qi21_sg(graph)["outputs"][slot]["name"]   # -20 边界输出槽
        fan_sel2 = sorted(
            (sg_links[l]["target_id"],
             _fan_name(sg_links[l]["target_id"], sg_links[l]["target_slot"]))
            for l in sg_nodes[I2I_SG_SEL2_ID]["outputs"][0]["links"] or [])
        assert fan_sel2 == [(-20, "prompt")], \
            f"[153].进编码文本 应单路出 IO槽 prompt(1015 编码器出子图:TE 双件迁主画布," \
            f"改吃宿主 prompt 出口;按名寻址),得 {fan_sel2}"
        # W2 反转(0928 PE 迁子图轮):主图零 PE 链件;[12] PE 专属TE经 pe_clip 一进线
        for banned in ("TextGenerate", "StringFormat", "RegexExtract", "BatchImagesNode"):
            hit = [n["id"] for n in graph["nodes"] if n["type"] == banned]
            assert not hit, f"i2i 主图应零 {banned}(PE 链已收进 [40] 子图),得 {hit}"
        # 1002 ⑬:pe_clip 槽撤+主图零 PE TE(迁子图 [4019])
        assert "pe_clip" not in [i["name"] for i in host["inputs"]], \
            "宿主应无 pe_clip 槽(1002 ⑬)"
        # 1002 ⑬:主图零 PE TE;1119 v2:Gem ⑤b 共吃主链 [2](独立 CLIP 退役)
        assert [n["id"] for n in graph["nodes"] if n["type"] == "CLIPLoader"
                and n["id"] != 2] == [], "主图应仅 [2] 主TE(⑬;1119 v2 零独立加载器)"

    def test_i2i_pe_chain_never_eats_assembly(self):
        """防环红线(map §六;§10.9 依赖环裁定=t2i 实战教训):i2i PE 链六件
        ([21][23][24][25][26][27])的每条连线输入,来源只许 -10 边界(裸指令/图/
        pe_clip)或链内件——装配全文([141]/[153] 出文)禁入 PE 链任何输入,否则
        数据环(141→PE→141)在引擎验证层无 lazy 豁免直接拒整 prompt。"""
        graph = GRAPHS["i2i"]
        sg = _qi21_sg(graph)
        sg_nodes, sg_links = _qi21_sg_nodes(graph), _qi21_sg_links(graph)
        for nid in I2I_PE_CHAIN_IDS:
            node = sg_nodes[nid]
            for inp in node.get("inputs", []):
                lid = inp.get("link")
                if lid is None:
                    continue
                l = sg_links[lid]
                # 1002 ⑬:[4019] PE 专属 TE 迁入子图=PE 链内件(直供 [4013].clip)
                assert l["origin_id"] == -10 or l["origin_id"] in I2I_PE_CHAIN_IDS \
                    or l["origin_id"] == 4019, \
                    f"i2i 防环红线违例:[{nid}].{inp.get('name')} 上游 {l['origin_id']}" \
                    f"(PE 链输入只许 -10 裸指令/图 或链内件(含 4019 PE TE),装配全文禁入)"

    def test_i2i_select_fixed_sentences_verbatim(self):
        """Minimal selection preserves text; final output reads canonical RGBA."""
        nodes = _qi21_sg_nodes(GRAPHS["i2i"])
        assert _widget(nodes[I2I_SG_ASM_ID], I2I_SG_ASM_WV["锁层A全文"]) == _wf_lock_a()
        selector_class = _load_my_node_class(I2I_SG_SEL_CLASS)
        assert selector_class is not None
        selector = selector_class()
        declared = selector.INPUT_TYPES()
        assert declared["required"] == {}
        assert list(declared["optional"]) == ["原始指令", "PE出文", "pe开关"]
        assert declared["optional"]["原始指令"][1] == {"forceInput": True}
        assert declared["optional"]["PE出文"][1] == {"forceInput": True, "lazy": True}
        assert declared["optional"]["pe开关"][1] == {"default": False}
        assert selector.RETURN_TYPES == ("STRING",)
        assert len(nodes[I2I_SG_SEL1_ID]["outputs"]) == 1
        raw, rewritten = " 原始指令\n尾行\t", " PE指令\n尾行\t"
        assert selector.select_instruction(原始指令=raw) == (raw,)
        assert selector.select_instruction(原始指令=raw, PE出文=rewritten, pe开关=True) == (rewritten,)
        assert selector.check_lazy_status(PE出文=None) == []
        assert selector.check_lazy_status(pe开关=True, PE出文=None) == ["PE出文"]
        for missing in (None, "", " \t\n"):
            with pytest.raises(ValueError, match="PE出文"):
                selector.select_instruction(原始指令=raw, PE出文=missing, pe开关=True)
        final_class = _load_my_node_class(I2I_SG_FINAL_CLASS)
        assert final_class is not None
        final = final_class()
        assert nodes[I2I_SG_SEL2_ID]["widgets_values"] == []
        assert list(final.INPUT_TYPES()["optional"]) == ["正向提示词", "负向提示词", "透明模式"]
        rgba = json.loads(BASES_JSON.read_text(encoding="utf-8"))["rgba"]
        assert final.compose(正向提示词=raw, 负向提示词="负向", 透明模式=True) == (
            f"{rgba['head_en']} {raw} {rgba['tail_en']}", "负向")
        assert final.compose(正向提示词=raw, 负向提示词="负向") == (raw, "负向")

    def test_i2i_pe_chain_consumers_lazy(self):
        """PE 链出线消费者 lazy 谓词(照 t2i M-4 同款,域=i2i PE 链终件 [27]):
        pe关 ⇒ PE 链六件零执行零 PE TE 装载的静态守卫——[27] 每条出线消费者必须
        为自研件且被喂槽声明 lazy(True)+实名懒钩子 check_lazy_status。"""
        graph = GRAPHS["i2i"]
        sg_nodes, sg_links = _qi21_sg_nodes(graph), _qi21_sg_links(graph)
        rx = sg_nodes[I2I_RX_ID]
        assert rx["type"] == "RegexExtract", f"[{I2I_RX_ID}] 应为 RegexExtract(谓词域锚)"
        for out in rx["outputs"]:
            for lid in (out.get("links") or []):
                assert lid in sg_links, \
                    f"[{I2I_RX_ID}].{out['name']} 出线 link{lid} 不在子图链接册(双写漂移)"
                l = sg_links[lid]
                tgt = sg_nodes[l["target_id"]]
                slot = tgt["inputs"][l["target_slot"]]["name"]
                cls = _load_my_node_class(tgt["type"])
                assert cls is not None, (
                    f"[{I2I_RX_ID}].{out['name']} 消费者 [{l['target_id']}]{tgt['type']}.{slot}"
                    f" 非自研件(静态不可证 lazy)——pe关零装载铁律要求 [27] 出线消费者"
                    f"全为 lazy 自研件")
                it = cls.INPUT_TYPES()
                decl = next((it[sec][slot] for sec in ("required", "optional")
                             if slot in it.get(sec, {})), None)
                assert decl is not None, \
                    f"{tgt['type']}.{slot} 不在 INPUT_TYPES 声明面(接口漂移)"
                meta = decl[1] if len(decl) > 1 and isinstance(decl[1], dict) else {}
                assert meta.get("lazy") is True, (
                    f"[{I2I_RX_ID}].{out['name']} 消费槽 {tgt['type']}.{slot} 未声明"
                    f" lazy(True)——pe关时强依赖仍拉 PE 链整跑+装载 PE TE")
                assert hasattr(cls, "check_lazy_status"), \
                    f"{tgt['type']} 缺实名懒钩子 check_lazy_status(lazy 槽永不请求=拿不到值)"

    def test_i2i_pe_off_lazy_dry_run(self):
        """pe关懒执行干跑(1001 同构集成静态锚;1010 重锚:PE TE 真身=子图 [4019],
        旧「主图 [12]」系 1002 ⑬ 迁子图前化石锚——此前因主图无 12 号平凡通过,
        1010 五参考占位 LoadImage 占用 12 号后此锚必须指向真身):pe关 ⇒ PE 链
        六件+[4019] PE 专属 TE 零入执行集;pe关路真源=裸指令(-10槽7←主图 [400])
        经 [4014] 择文直写臂进 [4011] 装配。"""
        graph = GRAPHS["i2i"]
        asg = _asg(graph)
        host = _host_of(graph, asg)
        idx = ASSEMBLY_PANEL_CONTROLS["i2i"].index("PE启用?")
        previous = host["widgets_values"][idx]
        host["widgets_values"][idx] = False
        try:
            reach = _reach_state(graph, 8)
            for nid in I2I_PE_CHAIN_IDS:
                assert not _reach_has(reach, asg["id"], nid), \
                    f"pe关 PE 链件 [{nid}] 不应入执行集(Select① 择直写臂,懒执行零装载)"
            assert not _reach_has(reach, asg["id"], I2I_PE_CLIP_ID), \
                "pe关 子图 [4019] PE 专属 TE 不应入执行集(零 PE TE 装载)"
            assert _reach_has(reach, None, 400), \
                "pe关 主图 [400](⑫ 前 [22])原始用户词应在执行集(直写选配臂真源=裸指令)"
            assert _reach_has(reach, asg["id"], I2I_SG_ASM_ID), \
                "pe关 [141] 装配全文件应在执行集(直写路=指令+BASE+美术风格底座)"
        finally:
            host["widgets_values"][idx] = previous

    def test_default_assembly_interlocks_library(self):
        """装配↔05 库逐字互锁(1001 同构集成:美术风格底座自 [110] 常量件迁 [141] 参数面):
        pe关直写路装配全文=[22]指令(官方换装例句)+MyQi21DaojieBase 人物
        base_text(逐字=05 库②层组合)+[141].锁层A全文参数(逐字=库首节美术风格底座常量);
        pe开路=PE 抽取文替①层(运行时文本,静态不可逐字——同 0926 裁定1 口径,
        本断言走 pe关选配臂核验真源)。"""
        graph = GRAPHS["i2i"]
        sg_nodes = _qi21_sg_nodes(graph)
        qi21 = {e["zh"]: e for e in
                json.loads(QI21_BASES_JSON.read_text(encoding="utf-8"))["types"]}
        # 1004 重锚:数据↔库②层逐字互锁废止(A4 库降级+正负拆开瘦身);美术风格底座↔库
        # 同废——改锁 两件横锁+三段自洽组合(指令+人物 positive_text+美术风格底座参数面)
        assert _widget(sg_nodes[I2I_SG_ASM_ID], I2I_SG_ASM_WV["锁层A全文"]) == _wf_lock_a(), \
            "i2i [4011] 锁层A全文参数 应=两件在档同值(1004 横锁)"
        assembled = "\n".join([
            _widget(_nodes(graph)[I2I_PSM_B_ID], 0),
            qi21["人物海报"]["positive_text"],
            _widget(sg_nodes[I2I_SG_ASM_ID], I2I_SG_ASM_WV["锁层A全文"])])
        want = "\n".join([I2I_B_SEG, qi21["人物海报"]["positive_text"], _wf_lock_a()])
        assert assembled == want, \
            "pe关直写路装配全文三段组合应自洽(1004 重锚:指令+人物positive_text+美术风格底座)"

    def test_lora_slot_present_and_bypassed(self):
        """0929 S3 收装:LoRA/支路/选择件/seed 全居加速子图([190] 宿主,id 沿用
        原选择件;[7] Cache MODEL 出线进子图=D4「Cache 留主图①块」);注入式
        MODEL/steps/latent/正源开关农场全拆(13 件);默认档=原生出图 干跑零
        LoRA(懒选择);T8 model=Cache 直连(经边界);0928 黑图修复正源分线:
        支路0=宿主 positive(双参考,link71)/支路1·2=宿主 positive_single(单参考,
        link70)——正源分线经边界槽内聚,语义零改动;TE-Speed 槽不在本件
        (白名单锁三域,任何未知类型即红)。"""
        graph = GRAPHS["i2i"]
        got = {(l[0], l[1], l[2], l[3], l[4], l[5]) for l in graph["links"]}
        for want in [  # D4 i2i 列边界;1015 编码器出子图:正源三线改 [4015]/[171] 根域直供
            (25, I2I_CACHE_ID, 0, I2I_XHOST_ID, 0, "MODEL"),        # [9]Cache → 加速宿主.model
            (279, I2I_SG_TE, 0, I2I_XHOST_ID, 1, "CONDITIONING"),   # [4015].positive(多参考) → 加速宿主.positive
            (280, I2I_SG_TE, 1, I2I_XHOST_ID, 2, "CONDITIONING"),   # [4015].negative → 加速宿主.negative
            (282, I2I_SG_TE1, 0, I2I_XHOST_ID, 3, "CONDITIONING"), # [171].positive → 加速宿主.positive_single
            (33, I2I_LATENT_SW_ID, 0, I2I_XHOST_ID, 4, "LATENT"),   # [20] 画幅开关 → 加速宿主.latent
            (85, I2I_XHOST_ID, 0, 5, 0, "LATENT"),                  # 加速宿主.latent → [5].samples(⑫:9→5)
            # 1017 型名穿界根线:[6] 型名出(槽4)→加速宿主「型名」入(槽5),
            # 子图内 -10:8→[7015] 槽4(自动档信号;TYPE_WIRE_OF_1017 同表)
            (4412, I2I_HOST_ID, 4, I2I_XHOST_ID, 5, "STRING"),
            # 1219:画布自带 [7050] 补参考图镜像——边界尾加 image_1/image_2/vae:
            # 宿主 ← [16] 画布预缩 / [505] 透明锚 / [3] VAELoader(与正向 [171] 同源)
            (8278, I2I_SCALE_IDS[0], 0, I2I_XHOST_ID, 8, "IMAGE"),
            (8279, 505, 0, I2I_XHOST_ID, 9, "IMAGE"),
            (8280, 3, 0, I2I_XHOST_ID, 10, "VAE"),
        ]:
            assert want in got, f"i2i 加速边界接线缺: link{want[0]}"
        # 1027 主图避遮挡只允许此 VAE 过线；所有条件线继续直连。
        nodes = _nodes(graph)
        reroutes = [n for n in graph["nodes"] if n["type"] == "Reroute"]
        assert [n["id"] for n in reroutes] == [7701], "主图仅允许 VAE 过线 [7701]"
        route = reroutes[0]
        assert route["inputs"] == [{"name": "", "type": "*", "link": 7801}]
        assert route["outputs"] == [{"name": "", "type": "VAE", "links": [37]}]
        incident = [l for l in graph["links"] if l[1] == 7701 or l[3] == 7701]
        assert sorted(incident) == [
            [37, 7701, 0, 5, 1, "VAE"],
            [7801, 3, 0, 7701, 0, "VAE"],
        ], "VAE 过线必须保持 [3]→[7701]→[5] 的原始槽位"
        source = nodes[3]["outputs"][0]
        assert source["type"] == "VAE" and source["links"].count(7801) == 1
        assert 37 not in source["links"], "源输出应仅登记过线入链，不能残留旧直连"
        target = nodes[5]["inputs"][1]
        assert target["type"] == "VAE" and target["link"] == 37
        assert all(l[1] != 7701 and l[3] != 7701
                   for l in graph["links"] if l[5] == "CONDITIONING"), "条件必须直连"
        _assert_accel_subgraph(
            graph, "i2i",
            xsg_uuid=I2I_XSG_UUID, host_id=I2I_XHOST_ID, sel_id=I2I_XSEL_ID,
            ks_direct=I2I_SAMPLER_ID, ks_viggle=I2I_SAMPLER_VIG_ID,
            lora_id=I2I_LORA_ID, turbo_chain=I2I_TURBO_CHAIN, seed_id=I2I_SEED_ID,
            e_chain=I2I_E_CHAIN,  # 1023 E混动臂(i2i 入列)
            e_neg_encode=I2I_NEG_ENCODE_ID,  # 1218:E臂负向改真编码(边界尾加 clip/负面文本两槽)
            e_neg_ref_slots=("image_1", "image_2", "vae"),  # 1219:i2i 画布自带 7050 镜像正向参考图/vae
            direct_lora=I2I_FIX_LORA_ID,  # 1101 用户令:i2i 原生臂补挂 Fix(7044→7010,对齐 t2i)
            default_mode=MODE_P,  # 1108 拉齐令:i2i 默认档4 PrunaAI(⑦臂已入列)
            pruna_chain={"lora": 7110, "guider": 7111, "sigmas": 7113, "sampler": 7112},
            note_id=7016,  # 1016 布局说明独立 Note；计算节点与连线保持不变
            save_id=8, model_src_id=I2I_CACHE_ID, latent_src_id=I2I_LATENT_SW_ID,
            pos_direct="positive", pos_accel="positive_single",
            # 1014 深夜定谳:五探针矩阵实证少步×多参考=黑(σ链/合并式双双落黑,0928 铁案
            # 不翻、σ表无罪)——viggle 段A/B 正源回 positive_single,与 Turbo 同源
            # (1016turbo:T8 单参考域由官方臂保守沿用)
            boundary_inputs=[("model", "MODEL"), ("positive", "CONDITIONING"),
                             ("negative", "CONDITIONING"), ("positive_single", "CONDITIONING"),
                             ("latent", "LATENT"), ("速度档位", "COMBO"), ("seed", "INT"),
                             ("σ表", "STRING"),
                             ("型名", "STRING"),   # 1017 型名穿界:尾加第九入槽
                             # 1218:E臂真负向编码件的两路输入(clip/装配层负面词);尾加第十、十一入槽
                             ("clip", "CLIP"), ("负面文本", "STRING"),
                             # 1219:E臂负向编码 [7050] 补参考镜像(镜像正向单参考编码 [171]:
                             # images.image_1←[16]、images.image_2←[505] 透明锚、vae←[3]);尾加三槽
                             ("image_1", "IMAGE"), ("image_2", "IMAGE"), ("vae", "VAE")],
            host_inputs=[("model", True, False), ("positive", True, False),
                         ("negative", True, False), ("positive_single", True, False),
                         ("latent", True, False), ("速度档位", False, True), ("seed", False, True),
                         ("σ表", False, True),
                         ("型名", True, False),    # 1017:宿主 idx5 接根线 4412
                         ("clip", True, False), ("负面文本", True, False),  # 1218:←[2] CLIPLoader / [6] 装配子图 negative
                         # 1219:i2i 画布自带 [7050] 参考镜像三槽(源与 [171] 相同)
                         ("image_1", True, False), ("image_2", True, False), ("vae", True, False)],
            viggle_class="SamplerCustomAdvanced", viggle_chain=QI21_VIG_CHAIN,  # 1014 官方化
            lora_class="ViggleTurboLora",
            vig_fix_lora=None,  # 1016 用户令:共用Fix 结案拆除(2016 转入的实验臂就此退役)
            style_lora=QI21_STYLE_LORA_ID,  # 1018inkling 用户令:入口水墨 LoRA [7034]×0.3 三支路共吃
            panel_extra=tuple(QI21_ACCEL_PANEL_DEFAULT),  # 2014 面板三控件(σ表九点官方表)
            # 2015 编码器出子图:[171] 迁主画布,子图可达性 dry-run 不适用——
            # 正源分线真锚=上方根域接线表(link279 [4015] 多参考/link282 [171] 单参考)
            te1_asg=None,
            # 1117 Gem ② 接棒:KSampler/LoraLoaderModelOnly 出禁面(主图恰 Gem 集
            # [8118]/[8112,8113],成员级例外由 TestGemTailContract1117 钉)
            banned_main_types=("easy compare", SPEED_SELECT_CLASS, "PrimitiveInt"),
            # T8_CLASS 随 FunAcc 臂退役(1016turbo)出禁面——主图禁面不增官方
            # 采样件类型; census 断言双保险
            # 旧注入式件 id 锚(0929 并行化拆除):171-174/183-185 已随 0928 PE 迁
            # 子图/单参考族转装配子图内部 id(不在主图=断言仍真)
            gone_main_ids=(I2I_LORA_PB_ID, I2I_LORA_SW_ID, 164, 165, 166,
                           174, 183, 184, 185, 186, 187, 188))
        # 0928 黑图修复硬约束(research/03 §1.3/§7.2):支路0 正源≠加速支路
        # (双参考 positive 槽0 vs 单参考 positive_single 槽3,两异源宿主输出槽直连;
        # 0929 S4/D10:positive_single 自槽4 上移一槽,prompt 迁最末槽4)
        # 2015 编码器出子图:宿主四条件出退役,双正源改根域 [4015]/[171] 直供加速
        # (真锚=上方接线表 link279/282;宿主收纯装配三出=prompt/画幅W/画幅H)
        host = _nodes(graph)[I2I_HOST_ID]
        assert [o["name"] for o in host["outputs"]] == \
            ["prompt", "画幅W", "画幅H", "negative", "型名", "使用类型画幅"], \
            "i2i 宿主原五槽保持，第六槽由真实内部节点输出BOOLEAN"
        # TE-Speed 槽禁入:全图(主图+两子图)节点类型白名单(0929 S3 扩三域;
        # ComfySwitchNode 恒留册=装配 [15]/[144]/[173]+主图 [20] 在用)
        sg_ids = {sg["id"] for sg in _sgs(graph)}
        for sg in _sgs(graph):
            for n in [*graph["nodes"], *sg["nodes"]]:
                if n.get("properties", {}).get("subgraph") in sg_ids:
                    continue  # 宿主节点 type=子图 uuid
                if sg["id"] == I2I_XSG_UUID and n["id"] == 7016 and n["type"] == "Note":
                    assert not n.get("inputs") and not n.get("outputs"), \
                        "i2i 加速说明 Note7016 必须独立且不参与计算连线"
                    continue
                assert n["type"] in I2I_NODE_TYPE_WHITELIST, \
                    f"i2i 未知节点类型 {n['type']!r}(TE-Speed 槽禁入本件,R26.4 再补)"

    def test_steps_panel_is_effective_value(self):
        """0929 并行化(R6):steps 联动机构拆除——步数回归各支路 KSampler widget
        ([8]=40/[189]=359,面板值即执行值);此处锁旧 steps 联动/档位件 id 全不在图
        (防重跑回退),结构断言在共用断言器。"""
        nodes = _nodes(GRAPHS["i2i"])
        for gone in (164, 165, 166, 30):
            assert gone not in nodes, \
                f"i2i: 旧注入式件 [{gone}] 应已拆除(0929 并行化)"

    def test_all_switches_default_off(self):
        """PE默认关闭；用途默认自由出图，画幅由同一用途自动路由。
        子图内[4022]无独立开关，[20]保存false与默认自由出图对应；透明仍自动。
        旧LoRA开关不复活。"""
        graph = GRAPHS["i2i"]
        nodes = _nodes(graph)
        sg_nodes = _qi21_sg_nodes(graph)
        sel1 = sg_nodes[I2I_SG_SEL1_ID]
        assert sel1["type"] == I2I_SG_SEL_CLASS and \
            sel1["widgets_values"] == [False], \
            "[152] 择文合成器保存默认应 False，PE 关路直写"
        sel2 = sg_nodes[I2I_SG_SEL2_ID]
        assert sel2["type"] == I2I_SG_FINAL_CLASS and sel2["widgets_values"] == [], \
            "[153] 最终输出应为零 widget 三输入接口"
        router = sg_nodes[4022]
        assert router["type"] == "MyQi21PurposeCanvas", "[4022] 应由同一组装用途自动路由画幅"
        assert router["widgets_values"] == [], "[4022] 不应有独立画幅开关"
        sg_links = _qi21_sg_links(graph)
        purpose_link = sg_links[router["inputs"][0]["link"]]
        assert (purpose_link["origin_id"], purpose_link["origin_slot"], purpose_link["target_id"]) == (-10, 7, 4022)
        route_output = sg_links[288]
        assert (route_output["origin_id"], route_output["target_id"], route_output["target_slot"], route_output["type"]) == (4022, -20, 5, "BOOLEAN")
        assert not any(edge["origin_id"] == -10 and edge["target_id"] == -20 for edge in sg_links.values())
        assert 19 not in nodes
        assert _links(graph)[32] == [32, I2I_HOST_ID, 5, I2I_LATENT_SW_ID, 2, "BOOLEAN"]
        assert nodes[I2I_HOST_ID]["widgets_values_named"]["组装用途"] == "自由出图"
        assert nodes[I2I_LATENT_SW_ID]["widgets_values"][0] is False, "[20] 画幅双路默认应 false"
        # 10-02 单口化:[144]/[173] 双闸门塌缩退役(原「默认 false」断言随之退场)
        host = nodes[I2I_HOST_ID]
        assert host["widgets_values"][2] == host["widgets_values_named"]["RGBA透明"] == "自动", \
            "[6] 面板「RGBA透明」是第三个控件，默认自动，位置值与具名值必须一致"
        assert I2I_LORA_PB_ID not in nodes and I2I_LORA_SW_ID not in nodes, \
            "i2i: 旧档位/[32] MODEL 开关应已拆除(0929 并行化)"

    def test_dual_channel_and_latent_dual_path(self):
        """edit 骨架保留:①双通道(BatchImagesNode 合批全部预缩图喂 TextGenerate.image
        =PE 看全图;子图双编码器 images.image_1/2 吃选定图且 RGBA 路同样接双图);
        ②latent 双路(宿主.latent→[20].on_false 跟随 image_1/[18] 空潜 on_true,
        KSampler.latent_image 上游=[20]);③预缩 1.5/1.0MP+官方示例双图+第三槽占位旁路(1010 三槽收口)。"""
        graph = GRAPHS["i2i"]
        nodes, links = _nodes(graph), _links(graph)
        sg_nodes, sg_links = _qi21_sg_nodes(graph), _qi21_sg_links(graph)
        batch = [n for n in sg_nodes.values() if n["type"] == "BatchImagesNode"]
        assert len(batch) == 1 and batch[0]["id"] == I2I_BATCH_ID, \
            "子图应恰 1 个 BatchImagesNode[25](PE 全图通道,0928 随 PE 链迁入)"
        wired = [i for i in batch[0]["inputs"] if i.get("link")]
        slots = {sg_links[i["link"]]["origin_slot"] for i in wired
                 if sg_links[i["link"]]["origin_id"] == -10}
        assert slots == {0, 1, 2}, \
            "合批上游应为 -10 槽0-2 三图边界(1015 编码器出子图后槽重索引:clip/vae 退役;" \
            "预缩图经宿主,PE 看全图;2010 三参考扩展,旁路槽照接线、执行图自动缺席)"
        tg = sg_nodes[I2I_TG_ID]
        assert sg_links[next(i["link"] for i in tg["inputs"] if i["name"] == "image")]["origin_id"] \
            == I2I_BATCH_ID, "TextGenerate.image 上游应 BatchImagesNode(子图内)"
        host = nodes[I2I_HOST_ID]
        for slot, want in zip((0, 1, 2), I2I_SCALE_IDS):
            assert links[host["inputs"][slot]["link"]][1] == want, \
                f"宿主 image 槽{slot} 上游应预缩件[{want}]"
        # 10-02 主编码双图→1010 三图(viggle 官方 1-3 张口径收口);单图编码=[171]
        # image_1 单内容参考(单参考正源,0928 黑图修复语义不动:两加速档仍走
        # positive_single)+1014 透明锚 image_2(专属边界槽9,不占三参考槽;
        # 三参考全效=原生出图档+PE 看图)
        for enc_id, want_n in ((I2I_SG_TE, 3), (I2I_SG_TE1, 2)):
            enc = nodes[enc_id]   # 1015 编码器出子图:[4015]/[171] 居主画布
            imgs = [i for i in enc["inputs"]
                    if i["name"].startswith("images.") and i.get("link")]
            assert len(imgs) == want_n, \
                f"[{enc_id}] 已接线图槽数应 {want_n}(2015 新序列化空置可选槽" \
                f"(image_3/4)物化在册不计;主编码三图/单图编码单内容参考+透明锚槽" \
                f"([171].image_2←根域 [505] 直连))"
            assert _widget(enc, TE_WV["resolution"]) == 0, \
                f"[{enc_id}] resolution 应 0(不重采样,画幅随输入图)"
        scales = {n["id"]: n for n in _by_type(graph, "ImageScaleToTotalPixels")}
        # 1119 P3 alpha 旁路:[8122] Mask 放大件入册(与输入预缩三件同类不同役)
        assert sorted(scales) == list(I2I_SCALE_IDS) + [8122], \
            f"预缩件 id 应 {list(I2I_SCALE_IDS) + [8122]}(P3 +8122),得 {sorted(scales)}"
        assert scales[I2I_SCALE_IDS[0]]["widgets_values"][1] == 1.0, \
            "画布预缩应 1.0MP(1014 定谳:1.5MP 超 viggle σ稳定区=随机黑塌缩;官方编辑甜点≈1MP)"
        assert all(scales[i]["widgets_values"][1] == 1.0 for i in I2I_SCALE_IDS[1:]), \
            "参考预缩应全 1.0MP(含 1010 第三对)"
        load_imgs = _by_type(graph, "LoadImage")
        assert sorted(_widget(n, 0) for n in load_imgs) == \
            ["", "clothing_light_blue_denim_shirt.png", "portrait_model_denim.png",
             "transparent_ref.png"], \
            "i2i 应预填官方示例双图+一占位空图+透明参考锚图(1010 三参考扩展/1014 透明锚)"
        assert sorted(n["id"] for n in load_imgs if n["mode"] == 4) == list(I2I_REF3_LOAD_IDS), \
            f"参考图3+透明锚 占位 LoadImage 应默认旁路(mode 4;[11] 已默认开启,2021 用户令),得 " \
            f"{[(n['id'], n['mode']) for n in load_imgs]}"
        assert all(n["mode"] == 4 for n in _by_type(graph, "ImageScaleToTotalPixels")
                   if n["id"] in (18,)), \
            "参考预缩[18] 应与占位[12]成对旁路(2021 用户令;单旁路 LoadImage 会因必填 image 缺失被拒)"
        assert next(n for n in load_imgs if n["id"] == 11)["mode"] == 0 and \
            next(n for n in _by_type(graph, "ImageScaleToTotalPixels")
                 if n["id"] == 17)["mode"] == 4, \
            "i2i: [11] 参考图2 默认开启(2021 双参考令);[17] 参考预缩默认旁路" \
            "(1022 用户令:ref2 原图直进 4015.image_2/装配子图,旁路=输入直通输出不断供)"
        assert next(n for n in _by_type(graph, "ImageScaleToTotalPixels")
                    if n["id"] == 16)["mode"] == 0, \
            "i2i: [16] 画布预缩(参考图1)应默认开启(1022 令只旁路 [17])"
        lsw = nodes[I2I_LATENT_SW_ID]
        assert lsw["outputs"][0]["type"] == "LATENT" and lsw["widgets_values"][0] is False, \
            "[20] 应为 LATENT 开关且默认 false"
        assert links[lsw["inputs"][0]["link"]][1] == I2I_SG_TE, \
            "[20].on_false 应 [4015].latent(1015 编码器出子图;跟随 image_1)"
        assert links[lsw["inputs"][1]["link"]][1] == I2I_EL_ID, \
            "[20].on_true 应 EmptyLatentImage[18]"
        # 0929 S3:KSampler.latent_image ← -10 latent 边界槽 ← 宿主.latent ← 主图 [20]
        xsg = _xsg(graph)
        _lat = next(i for i in _sg_nodes(xsg)[I2I_SAMPLER_ID]["inputs"]
                    if i["name"] == "latent_image")
        _ll = _sg_links(xsg)[_lat["link"]]
        assert (_ll["origin_id"], _ll["origin_slot"]) == (-10, 4), \
            "KSampler.latent_image 应接 -10 latent 槽(←宿主.latent←主图 [20] 画幅开关)"
        cache = _by_type(graph, "QwenImage21Cache")
        assert len(cache) == 1 and cache[0]["widgets_values"] == ["auto", "default"], \
            "应恰 1 个 QwenImage21Cache(auto/default)恒挂 MODEL 链"

    def test_transparent_ref_anchor_boundary_1014(self):
        """1014 透明参考锚(方案 B 专属锚路,先红/守恒子集分明;T5 手术验收锚):
        【先红子集】装配子图边界第 10 槽「透明锚」全字段在位(id uuid 非空+pos
        布场,pos[0]<[171].pos[0]=6200——横排测试 test_horizontal_layout 对
        origin_id==-10 线取 sg["inputs"][origin_slot]["pos"][0] 且豁免集恒空,
        新锚线必须右向);子图内该锚仅扇出一线 (-10,槽9)→[171].images.image_2
        (槽3=autogrow 图槽追加在 vae 后,与 [4015] 三图件槽序同构,prompt 后移
        槽4=线35 随迁);双侧(工作流+蓝图)sg.state.lastLinkId≥218(基线现值
        216 实测);根域 [505] LoadImage 双槽模板(IMAGE/MASK)默认 mode4 旁路
        (与 [12] 占位同手法,文件名随 LoadImage 全名单断言)。
        【守恒子集·手术前恒真】共槽禁令:boundary image_2.linkIds 恒 [6,47]
        (透明锚不得复用既有三参考边界槽);条件式防回归硬锚:[171].images
        .image_2 一旦在场,上游必 (-10,9) 透明锚而非 (-10,3) 参考边界(槽缺席
        =真空不判)。"""
        graph = GRAPHS["i2i"]
        sg = _qi21_sg(graph)
        sg_nodes, sg_links = _qi21_sg_nodes(graph), _qi21_sg_links(graph)
        # ── 先红子集(1015 编码器出子图役:边界槽「透明锚」退役,锚路改根域直连;
        # 组装用途轮:边界尾加第八槽「组装用途」COMBO=宿主面板第五控)──
        assert len(sg["inputs"]) == 8 and \
            [i["name"] for i in sg["inputs"]] == \
            ["image_1", "image_2", "image_3", "指令", "型选择", "PE启用?", "RGBA透明", "组装用途"], \
            f"i2i 装配子图边界入槽应收 8(clip/vae/透明锚 随编码器出子图退役;组装用途尾加),得 " \
            f"{[(i, s2['name']) for i, s2 in enumerate(sg['inputs'])]}"
        l276 = next(l for l in graph["links"] if l[0] == 276)
        assert (l276[1], l276[3]) == (505, I2I_SG_TE1) and l276[5] == "IMAGE" and \
            _nodes(graph)[I2I_SG_TE1]["inputs"][l276[4]]["name"] == "images.image_2", \
            "透明锚应根域直连:link276 [505].IMAGE → [171].images.image_2" \
            "(1015 编码器出子图;不再经子图边界槽)"
        bp = json.loads(I2I_BLUEPRINT.read_text(encoding="utf-8"))
        bp_sg = next(s for s in bp["definitions"]["subgraphs"]
                     if "提示词类型优化子图" in s["name"])
        assert sg["state"]["lastLinkId"] >= 218 and bp_sg["state"]["lastLinkId"] >= 218, \
            f"双侧 sg.state.lastLinkId 应≥218(透明锚连线随迁,基线 216 实测),得 " \
            f"wf={sg['state']['lastLinkId']}/bp={bp_sg['state']['lastLinkId']}"
        root = _nodes(graph)
        assert 505 in root and root[505]["type"] == "LoadImage", \
            "i2i 根域应设 [505] LoadImage 透明参考锚模板"
        assert [(o["name"], o["type"]) for o in root[505]["outputs"]] == \
            [("IMAGE", "IMAGE"), ("MASK", "MASK")], \
            "[505] 应为 LoadImage 双槽模板(IMAGE/MASK,与 [12] 占位同形)"
        assert root[505]["mode"] == 4, \
            "[505] 透明锚模板应默认 mode4 旁路(与 [12] 占位同手法)"
        # ── 守恒子集(1015 后):共槽禁令根域化——[171].image_2 恒吃 [505] 透明锚,
        # 不复用 [17] 参考预缩槽(防回接错线)
        host_img2 = next(i for i in root[I2I_HOST_ID]["inputs"] if i["name"] == "image_2")
        assert host_img2.get("link") == 6, \
            f"宿主 image_2 应恒单线(link6←[17] 预缩),得 {host_img2.get('link')}"

    def test_speed_negative_mirrors_ref_encoder_1219(self):
        """1219:画布自带 [7050](E臂真负向编码)在 i2i 域镜像正向单参考编码 [171] 的参考
        输入(images.image_1/image_2/vae)——与运行时 qwen21_speed._mirror_reference_inputs
        同口径;否则在 ComfyUI 里直接跑 i2i 画布并手切档 3 时 cfg4 正负不对称(负向缺参考
        信号;E 臂视觉实弹未做)。装配:加速子图边界尾加 image_1/image_2/vae 三槽,宿主 [7] 分别接
        [16] 画布预缩、[505] 透明锚、[3] VAELoader(与 [171] 三源逐一对齐),子图内 -10→[7050]。"""
        graph = GRAPHS["i2i"]
        nodes, links = _nodes(graph), _links(graph)
        sg = _xsg(graph)
        sg_nodes, sg_links = _sg_nodes(sg), _sg_links(sg)
        b_idx = {x["name"]: i for i, x in enumerate(sg["inputs"])}
        assert [sg["inputs"][b_idx[n]]["type"] for n in ("image_1", "image_2", "vae")] == \
            ["IMAGE", "IMAGE", "VAE"], "加速子图边界尾三槽应 IMAGE/IMAGE/VAE"
        host = nodes[I2I_XHOST_ID]
        host_slots = {i["name"]: i for i in host["inputs"]}
        enc = nodes[I2I_SG_TE1]  # [171] 正向单参考编码(E 臂正源 positive_single)
        enc_in = {i["name"]: i for i in enc["inputs"]}
        neg = sg_nodes[I2I_NEG_ENCODE_ID]
        neg_in = {i["name"]: i for i in neg["inputs"]}
        for slot_name, host_name, bname in (
                ("images.image_1", "image_1", "image_1"),
                ("images.image_2", "image_2", "image_2"),
                ("vae", "vae", "vae")):
            # 子图内:-10 边界槽 → [7050] 同名输入,且边界槽只喂 [7050]
            l_inner = sg_links[neg_in[slot_name]["link"]]
            assert (l_inner["origin_id"], l_inner["origin_slot"], l_inner["target_id"]) == \
                (-10, b_idx[bname], I2I_NEG_ENCODE_ID), \
                f"[7050].{slot_name} 应由边界「{bname}」槽驱动,得 {l_inner}"
            assert sg["inputs"][b_idx[bname]]["linkIds"] == [l_inner["id"]], \
                f"边界「{bname}」槽应只喂 [7050],得 {sg['inputs'][b_idx[bname]]['linkIds']}"
            # 宿主根线:与 [171].{slot_name} 同源同槽同型(16 / 505 / 3)
            l_host = links[host_slots[host_name]["link"]]
            l_enc = links[enc_in[slot_name]["link"]]
            assert (l_host[1], l_host[2], l_host[5]) == (l_enc[1], l_enc[2], l_enc[5]), \
                f"宿主「{host_name}」源应与 [171].{slot_name} 相同,得 {l_host} vs {l_enc}"
            assert (l_host[3], l_host[4]) == \
                (I2I_XHOST_ID, host["inputs"].index(host_slots[host_name])), \
                f"宿主「{host_name}」线应落在 [7] 对应槽,得 {l_host}"
        # 三源具体锚:画布预缩 [16] / 透明锚 [505] / VAELoader [3]
        assert [links[host_slots[n]["link"]][1] for n in ("image_1", "image_2", "vae")] == \
            [I2I_SCALE_IDS[0], 505, 3]
        # 蓝图同构由 TestAccelBlueprintAnchors1016 canonical 对比兜底

    def test_preview_and_rgba_formula(self):
        """Preview and boundary text outputs use the three-slot final output."""
        graph = GRAPHS["i2i"]
        links = _links(graph)
        nodes, internal_links = _qi21_sg_nodes(graph), _qi21_sg_links(graph)
        previews = _by_type(graph, "easy showAnything")
        assert len(previews) == 1 and previews[0]["id"] == I2I_PREVIEW_ID
        preview_link = links[previews[0]["inputs"][0]["link"]]
        assert (preview_link[1], preview_link[2]) == (I2I_HOST_ID, 0)
        final = nodes[I2I_SG_SEL2_ID]
        assert final["type"] == I2I_SG_FINAL_CLASS
        assert final["widgets_values"] == []
        assert [slot["name"] for slot in final["inputs"]] == ["正向提示词", "负向提示词", "透明模式"]
        for name, origin in (("正向提示词", (I2I_SG_ASM_ID, 0)),
                             ("负向提示词", (I2I_SG_ASM_ID, 1)),
                             ("透明模式", (I2I_SG_RGBA_SEL, 0))):
            edge = internal_links[next(slot["link"] for slot in final["inputs"] if slot["name"] == name)]
            assert (edge["origin_id"], edge["origin_slot"]) == origin
        assert [slot["name"] for slot in final["outputs"]] == ["进编码正向文本", "进编码负向文本"]
        for output_slot, boundary_slot in ((0, 0), (1, 3)):
            edges = [internal_links[identifier] for identifier in final["outputs"][output_slot]["links"]]
            assert [(edge["target_id"], edge["target_slot"]) for edge in edges] == [(-20, boundary_slot)]

    def test_no_custom_titles_except_selfbuilt(self):
        """(第二域副本=TestI2IContract 域)标题铁律 1002 大轮重立:全节点带号
        双名(⑤⑧+⑨补用户裁定推翻 0924-r8 核心零 title;i2i 空标题清欠)。
        1017up4 例外如实锚:超分四法宿主([503]D/[511-513])title=蓝图镜像题名
        (超分·A潜空间重采样 等,镜像三锚之一;一法一蓝图锚 t2i/i2i 两件,
        题名不含宿主 id 故不带号——[7]/[6] 宿主带号系每件独立蓝图先例,不适用)。"""
        import re as _re
        graph = GRAPHS["i2i"]
        sg, xsg = _qi21_sg(graph), _xsg(graph)
        for n in [*graph["nodes"], *sg["nodes"], *xsg["nodes"]]:
            if n.get("properties", {}).get("subgraph") in {s["id"] for s in _sgs(graph)} \
                    and n["type"] in {s["id"] for s in _sgs(graph)
                                      if s["name"] in {UP4[t]["name"] for t in "D"}}:
                continue  # 1017up4:超分四法宿主 title=镜像三锚(见 docstring)
            title = n.get("title")
            assert isinstance(title, str) and _re.match(r"^\[\d+\] ", title), \
                f"i2i 节点 [{n['id']}]{n['type']} title 应带号双名,得 {title!r}"
        assert _host_of(graph, xsg)["title"] == "[7] 加速子图"
        assert _host_of(graph, sg)["title"] == "[6] 文本提示词类型优化子图"

    def test_note_documents_mechanism_and_slots(self):
        """说明 Note 要点锁:生修合一机制纠正/指令×装配关系/加速区=三支路并行+单选择件
        (0929 并行化:懒执行/seed 单源/零真重复/依赖警示)/TE-Speed 不在本件/画幅随
        输入图/维护警示(生成器幂等)。Note 被重跑回退即红。
        (组装用途轮起 402 双异文:短卡=速查卡,机制要点住长文 wvn.text——
        _md_note_text 读取面随迁,token 面零漂移。)"""
        note = _md_note_text(_by_type(GRAPHS["i2i"], "MarkdownNote")[0])
        for token in ("生修合一", "指令=改什么", "指令即主体", "无传统 img2img",
                      "LoraLoaderModelOnly", I2I_LORA_FILE,
                      "[7010]", "[7028]",   # 1016turbo:T8 [7013]→官方臂 [7028]
                      "TE-Speed 槽不在本件", "画幅随输入图", "qi21_daojie_i2i_0924.py",
                      "05-道劫规范提示词库.md", "MyQi21DaojieBase", "BatchImagesNode",
                      "ImageScaleToTotalPixels", RGBA_HEAD_ZH,
                      # 0929 并行化轮:三支路+单选择件文案+依赖警示+T8 事实
                      *I2I_PARALLEL_NOTE_TOKENS,
                      # 0928 PE 迁子图轮:面板开关+全子图内口径
                      "PE启用?", "全程子图内",
                      # 1014 透明锚轮:透明参考锚挂法机制说明随手术批入 Note
                      "透明参考锚", "transparent_ref.png"):
            assert token in note, f"i2i Note 缺要点: {token!r}"


# ── 7. 计数锚(防漂移):krea2 36 件不变 + QwenImage2.1 7 自研件(+3 官方)───
# 口径注:本锚按目录 json 实数(krea2 全量=桥 API 8 + 画布件 28,09-23 现状)。
# AGENTS.md「krea218」是 09-15 静态自研 MY- 流的历史账口径,与目录文件数
# 非同一账本;本测试锁目录实数——任何件数漂移(误删/误增)即红。
# 09-23 午:道劫直写旧件 qwen21-daojie-t2i 退役删除,7→6(自研 4→3)。
# 09-24:i2i 新件 qi21-道劫-i2i 入库(2_图生图 新功能子夹),6→7(自研 3→4)。
# 10-02:Q2-1 自研扩批五件入库(1_文生图 qwen21-daotu-rgba-t2i/
# qwen21-t2i-seedvr2/qwen21-titlecard-t2i + 2_图生图 qwen21-multiref-edit/
# qwen21-pose-edit,台账=漫影工作流清单.md 同批;全树 75→80),
# 12→17(官方/社区不动,+5 自研件)。
# 10-01 深夜:社区模板批入库(Trellis 10-01-community-workflow-import),
# 3_社区模板/ 四件(宏雷两件原样+黑鹤两件本地化改造,台账=漫影工作流清单
# .md 同批;全树 69→75),8→12(自研/官方不动,+4 社区件)。

# ── 6g. SeedVR2 放大尾档+rgthree 对比件契约(1002 衔接批,Trellis
# 10-02-qi21-subgraph-singleport implement 步6-9;prd ㉕㉖;手术脚本
# qi21_linkage_surgery_1002.py;参数真源=qwen21-t2i-seedvr2.json 只读拷贝)──


SVR2_DIT, SVR2_VAE, SVR2_UP = 501, 502, 503      # ⑤放大尾档四件组(500 段新带)
SVR2_SAVE, SVR2_CMP = 504, 505                    # t2i 另有 [505] 对比件(㉖)
SVR2_DIT_FILE = "seedvr2_7b_sharp_fp8_e4m3fn.safetensors"
SVR2_VAE_FILE = "ema_vae_fp16.safetensors"
SVR2_SAVE_PREFIX = "道劫-文生图-超分-"      # t2i 件 504 前缀(1119 道劫语义正名)
SVR2_SAVE_PREFIX_I2I = "道劫-图生图-超分-"   # i2i 件 504 前缀(同令)
# 1017up4 超分四法收装:⑤组框改名扩罩(罩 A/B/C/D 四宿主;[501][502][503 旧件]
# 随迁入 D 子图定义,主图只剩宿主);旧题名留档防回退
SVR2_GROUP_TITLE = "道劫·⑤超分尾档"   # 1018 删 A/C:四法→B/D 两法
SVR2_GROUP_TITLE_LEGACIES = ("道劫·⑤SeedVR2放大尾档", "道劫·⑤超分四法尾档")
# 1017up4 四法定义/宿主锚(蓝图=施工员产物逐字引用;一法一蓝图锚 t2i/i2i 两件)
UP4 = {
    # 1018 终版:A/B/C 三法全删(用户裁「只用 SeedVR2」),唯余 D
    "D": {"name": "道劫·超分·SeedVR2", "host": {"qi21": 503, "i2i": 503},
          "wv": [0, 2048], "bp": "qi21-道劫-超分-SeedVR2.json"},
}
UP4_TITLE = {"D": "超分·D SeedVR2"}
# 母线信号扇出槽(design §4;槽序=定义 inputs 序 image0/model1/pos2/neg3/vae4)
UP4_BUS_SRC = {
    "qi21": {"src": 5, "model": 4203, "pos": 4015, "neg": 4016, "neg_slot": 0, "vae": 4202},
    # 1022 i2i 洗底收装随迁:src 509(平铺回拼件)→5([5]→[7500] 同 t2i 形)
    "i2i": {"src": 5, "model": 9, "pos": 4015, "neg": 4015, "neg_slot": 1, "vae": 3},
}
# 1022 洗底子图(t2i 先收/i2i 随收;用户令「洗底链做成子图」+「(i2i)④b 不像
# 文生图做成子图呢」):[5]→[7500 宿主]→洗后消费(t2i=[8]存盘+[505]对比+
# [503]超分;i2i=[8]+[503]);内部五件参数逐字承 1015 平铺链(阈值 0.996=
# α<0.004 盖 PNG-0 域/SRC×实心0/原α直通);宿主常开 mode0 恒在⑤组框外
# (Ctrl+B 整组旁路语义不裹挟);不透明时空转。手术 qi21_t2i_wash_subgraph_
# 1022.py + qi21_i2i_wash_subgraph_1022.py(fail-closed;蓝图 SeedVR2 制同
# uuid 跨画布恒等共用)。
T2I_WASH_SG_NAME = "道劫·④b·洗底·透明除渣"
T2I_WASH_HOST = 7500
T2I_WASH_SPLIT, T2I_WASH_TH, T2I_WASH_MASK, T2I_WASH_PD, T2I_WASH_JOIN = \
    7506, 7507, 7508, 7509, 7510
WASH_BP = _TESTS_DIR.parent / "my_nodes/subgraphs/qi21-道劫-洗底-透明除渣.json"


class TestSeedVR2TailContract1002:
    """㉕ 尾档结构锚(t2i/i2i;1017up4 收装形):[5]/[509] 解码扇出喂母线首段
    (t2i [5] 扇出 [8]+[505]+A 宿主 [506];i2i [509]→[511]);四法=A/B/C/D 四宿主
    串联母线 源→A→B→C→D([503] 原位收装)→[504](+t2i [505] 对比件);
    DiT/VAE 逐字锚随迁 D 子图内 [501]/[502](wv 逐字不动),[503] 旧件让位=[7401]
    (同值表,seed 位改 0 由 PrimitiveInt 单源喂);⑤组框改名「超分四法尾档」罩
    四宿主=Ctrl+B 整组旁路语义载体;edit 零尾档(用户令只点 t2i+i2i)。
    ㉖ 对比件锚(t2i 专属):image_a=[5] 直出/ image_b=[503 宿主] 2K,滑帘对比。"""

    def test_tail_group_present_and_bypass_semantics(self):
        for name in ("qi21", "i2i"):
            graph = GRAPHS[name]
            nodes = _nodes(graph)
            grp = next((g for g in graph["groups"]
                        if g.get("title", "").startswith(SVR2_GROUP_TITLE)), None)
            assert grp is not None, \
                f"{name}: 缺⑤超分尾档组框(锚={SVR2_GROUP_TITLE!r}…;Ctrl+B 整组旁路语义载体)"
            assert not [g for g in graph["groups"]
                        if any(g.get("title", "").startswith(x)
                               for x in SVR2_GROUP_TITLE_LEGACIES)], \
                f"{name}: 旧⑤题名 {SVR2_GROUP_TITLE_LEGACIES} 残留(改名回退哨兵)"
            gx0, gy0 = grp["bounding"][0], grp["bounding"][1]
            gx1 = gx0 + grp["bounding"][2]
            gy1 = gy0 + grp["bounding"][3]
            # 1017up4 罩集=A/B/C/D 四宿主+[504](+t2i [505]);[501][502] 随迁 D 子图
            # 定义,主图零实体(子图内 groups 恒空=蓝图极简形)
            cover = [UP4["D"]["host"][name]]
            if name == "qi21":
                cover.append(SVR2_CMP)
            # 1118末 用户令:[504] 挪画布最右并出 ⑤ 组(Gem 出图存图常开,画布
            # 语义对齐运行时——API 孪生不带组框 504 恒活;旧「504 在组内随组
            # Ctrl+B」语义随 SeedVR 尾档退位而废止)。补断言:504 必在 ⑤ 组外。
            svr_box = (grp["bounding"][0], grp["bounding"][1],
                       grp["bounding"][0] + grp["bounding"][2],
                       grp["bounding"][1] + grp["bounding"][3])
            save_n = nodes[SVR2_SAVE]
            assert not (svr_box[0] <= save_n["pos"][0]
                        and save_n["pos"][0] + save_n["size"][0] <= svr_box[2]
                        and svr_box[1] <= save_n["pos"][1]
                        and save_n["pos"][1] + save_n["size"][1] <= svr_box[3]), \
                f"{name}: [504] 应在 ⑤ 组框之外(1118 用户令=画布最右,Gem 存图常开)"
            for nid in cover:
                n = nodes[nid]
                assert (gx0 <= n["pos"][0] and n["pos"][0] + n["size"][0] <= gx1
                        and gy0 <= n["pos"][1] and n["pos"][1] + n["size"][1] <= gy1), \
                    f"{name}: ⑤组框未罩住 [{nid}](框选本组 Ctrl+B 语义成员)"

    def test_tail_wiring_and_widgets(self):
        for name in ("qi21", "i2i"):
            graph = GRAPHS[name]
            nodes, links = _nodes(graph), _links(graph)
            # D 收装 census:主图=[503] 宿主;501/502/7401 在 D 子图内(wv 随迁逐字)
            sgD = next(sg for sg in _sgs(graph) if sg["name"] == UP4["D"]["name"])
            host = nodes[SVR2_UP]
            assert host["type"] == sgD["id"] and \
                host["properties"]["subgraph"] == sgD["id"], \
                f"{name}: [{SVR2_UP}] 应=D 宿主(原位收装,id 沿用)"
            assert host["widgets_values"] == UP4["D"]["wv"], \
                f"{name}: D 宿主 widgets 应 [seed,目标短边]={UP4['D']['wv']}(seed 首位续真 seed_widgets['503']==0)"
            dn = _sg_nodes(sgD)
            assert dn[SVR2_DIT]["widgets_values"][0] == SVR2_DIT_FILE, \
                f"{name}: D 子图 [501] 应 sharp 7B fp8 权重逐字(随迁不动)"
            assert dn[SVR2_VAE]["widgets_values"][0] == SVR2_VAE_FILE, \
                f"{name}: D 子图 [502] 应 ema_vae_fp16 逐字(随迁不动)"
            assert dn[7401]["widgets_values"] == [0, "fixed", 2048, 4096, 1, False,
                                                  "lab", 0, 0, 0, 0, "none", False], \
                f"{name}: D 子图 [7401] wv 逐字(原 [503] 值表,seed 位改 0 由单源喂),得 {dn[7401]['widgets_values']}"
            want_pfx = SVR2_SAVE_PREFIX if name == "qi21" else SVR2_SAVE_PREFIX_I2I
            assert nodes[SVR2_SAVE]["widgets_values"] == ["自动", want_pfx, ""], \
                f"{name}: [{SVR2_SAVE}] 前缀应 {want_pfx!r}(1119 道劫语义正名,按件分值)"
            # 子图内接线:501:0→7401:1 / 502:0→7401:2(原根线 203/204 随迁形)
            dl = _sg_links(sgD)
            dit_l = [l for l in dl.values() if l["origin_id"] == SVR2_DIT]
            vae_l = [l for l in dl.values() if l["origin_id"] == SVR2_VAE]
            assert len(dit_l) == 1 and (dit_l[0]["target_id"], dit_l[0]["target_slot"]) == (7401, 1), \
                f"{name}: D 子图 [501]:0 应只喂 [7401]:1(dit)"
            assert len(vae_l) == 1 and (vae_l[0]["target_id"], vae_l[0]["target_slot"]) == (7401, 2), \
                f"{name}: D 子图 [502]:0 应只喂 [7401]:2(vae)"
            # 主图母线:t2i [5] 扇出=[8]/[505]/[506=A];i2i [509]→[511=A] 首段
            # +末段 [513=C]:0→[503]:0;[503] 出扇出 [504](+t2i [505])不变
            src = UP4_BUS_SRC[name]["src"]
            # 1022 洗底子图:t2i/i2i 母线同插洗底宿主 [5]→[7500]→[503](洗后再超分)
            # 1108 二采退役:母线回 [5]→[7500]→[503] 直连
            chain = [src, T2I_WASH_HOST, SVR2_UP]
            for a, b in zip(chain, chain[1:]):
                got = [l[0] for l in graph["links"] if l[1] == a and l[2] == 0
                       and l[3] == b and l[4] == 0]
                assert len(got) == 1, \
                    f"{name}: 母线段 [{a}]:0→[{b}]:0 应恰一线(design §1 串联母线),得 {got}"
            if name == "qi21":
                out5 = sorted(l[0] for l in graph["links"] if l[1] == 5)
                assert out5 == [7930], \
                    f"qi21: [5] 应只扇出 [7500 洗底宿主](1108 二采退役恢复直连),得 {out5}"
                out_w = sorted(l[3] for l in graph["links"] if l[1] == T2I_WASH_HOST)
                assert out_w == sorted([8, SVR2_CMP, SVR2_UP, 8120]), \
                    f"qi21: [7500] 应扇出 [8]+[505]+[503]+[8120](洗底后四消费;1119 P3 拆 alpha 入口),得 {out_w}"
            else:
                out5 = sorted(l[0] for l in graph["links"] if l[1] == 5)
                assert out5 == [219], \
                    f"i2i: [5] 应只扇出 [7500 洗底宿主](1022 收装;旧平铺直连随令翻篇),得 {out5}"
                out_w = sorted(l[3] for l in graph["links"] if l[1] == T2I_WASH_HOST)
                assert out_w == sorted([8, SVR2_UP, 8120]), \
                    f"i2i: [7500] 应扇出 [8]+[503]+[8120](洗底后三消费;1119 P3 拆 alpha 入口),得 {out_w}"
            assert _input_src(nodes, links, SVR2_SAVE, "images") == 8121, \
                f"{name}: [{SVR2_SAVE}].images 应接 [8121] JoinImageWithAlpha 回贴产物(1119 P3 ⑤b 接棒)"

    def test_comparer_t2i_only(self):
        graph = GRAPHS["qi21"]
        nodes, links = _nodes(graph), _links(graph)
        cmp_n = nodes[SVR2_CMP]
        assert cmp_n["type"] == "Image Comparer (rgthree)", \
            f"qi21: [{SVR2_CMP}] 应 rgthree 对比件,得 {cmp_n['type']}"
        assert _input_src(nodes, links, SVR2_CMP, "image_a") == T2I_WASH_HOST, \
            "[505].image_a 应接 [7500] 洗底后直出图(1022 起;与 [8] 存盘同源,放大前)"
        assert _input_src(nodes, links, SVR2_CMP, "image_b") == SVR2_UP, \
            "[505].image_b 应接 [503] 2K 图(放大后,滑帘对比细节增益)"
        # 1117 Gem ② 接棒:[504] 改吃 [8120](旧式 [503]→[504] 线 205 已摘),
        # [503] 出扇出只剩对比件一线——504 侧不再进本断言(否则 RHS 混入 8236 必红)
        up_out = sorted(nodes[SVR2_UP]["outputs"][0]["links"] or [])
        assert up_out == sorted([_link_of(nodes, links, SVR2_CMP, "image_b")]), \
            f"[503] 输出应恰扇出 [505](对比;2K 存盘改吃 Gem [8120],1117),得 {up_out}"

    def test_wash_subgraph_1022(self):
        """1022 洗底子图(t2i 先收/i2i 随收;用户令「洗底链做成子图」+「(i2i)
        ④b 不像文生图做成子图呢」):1015 洗底链(阈值 0.996=α<0.004 判透明/
        SRC×实心0 除尽透明区 RGB/原α直通回拼零二值化)同参数收装为子图
        「道劫·④b·洗底·透明除渣」,t2i/i2i 跨画布恒等定义(SeedVR2 制同 uuid);
        宿主 [7500] 常开 mode0 恒在⑤组框外(Ctrl+B 整组旁路语义不裹挟洗底);
        母线 [5]→[7500]→洗后消费(t2i 三消费 [8]+[505]+[503];i2i 双消费
        [8]+[503]);不透明时空转(阈值门全通,恒等直通)。"""
        for name, consumers in (("qi21", ((8, "images"), (SVR2_CMP, "image_a"), (SVR2_UP, "image"))),
                                ("i2i", ((8, "images"), (SVR2_UP, "image")))):
            graph = GRAPHS[name]
            nodes, links = _nodes(graph), _links(graph)
            sg = next(s for s in _sgs(graph) if s["name"] == T2I_WASH_SG_NAME)
            host = nodes[T2I_WASH_HOST]
            assert host["type"] == sg["id"] == host["properties"]["subgraph"], \
                f"{name}: [7500] 应挂洗底子图定义(宿主三锚:type/properties/subgraph)"
            assert host.get("mode", 0) == 0, "洗底宿主应常开(常驻主路,不透明空转)"
            g5 = next(g for g in graph["groups"]
                      if g["title"].startswith(SVR2_GROUP_TITLE))
            bx, by, bw, bh = g5["bounding"]
            assert not (bx <= host["pos"][0] and host["pos"][0] + host["size"][0] <= bx + bw
                        and by <= host["pos"][1]
                        and host["pos"][1] + host["size"][1] <= by + bh), \
                "洗底宿主应恒在⑤组框外(整组旁路语义载体不裹挟洗底)"
            dn = _sg_nodes(sg)
            assert dn[T2I_WASH_SPLIT]["type"] == "SplitImageWithAlpha"
            assert dn[T2I_WASH_TH]["type"] == "ThresholdMask" \
                and dn[T2I_WASH_TH]["widgets_values"] == [0.996], \
                "阈值门应 0.996(2015 双因子修订值随迁:PNG-0 域 α<1/255 全盖)".replace("2015", "1015")
            assert dn[T2I_WASH_MASK]["type"] == "SolidMask" \
                and dn[T2I_WASH_MASK]["widgets_values"] == [0, 64, 64], \
                "实心黑应 value0/64²(合成除渣用,常量零污染)"
            assert dn[T2I_WASH_PD]["type"] == "PorterDuffImageComposite" \
                and dn[T2I_WASH_PD]["widgets_values"] == ["SRC"], \
                "合成应显式 SRC(SRC×source_alpha=透明区 RGB 归零)"
            assert dn[T2I_WASH_JOIN]["type"] == "JoinImageWithAlpha"
            dl = _sg_links(sg)
            raw_a = [l for l in dl.values() if l["origin_id"] == T2I_WASH_SPLIT
                     and l["origin_slot"] == 1 and l["target_id"] == T2I_WASH_JOIN]
            assert len(raw_a) == 1, "拆α原始 MASK 应恰一线直喂回拼(α 通道零二值化)"
            assert any(l["origin_id"] == -10 for l in dl.values()) \
                and any(l["target_id"] == -20 for l in dl.values()), \
                "边界链应在场(入:-10→拆α;出:回拼→-20)"
            for tgt, slot in consumers:
                assert _input_src(nodes, links, tgt, slot) == T2I_WASH_HOST, \
                    f"{name}: [{tgt}].{slot} 应接洗底后图(1022 收装,洗后消费同源)"
            # 蓝图镜像(SeedVR2 制同 uuid):除 id 外 canonical 全等(两画布恒等定义各自对拍)
            bp = json.loads(WASH_BP.read_text(encoding="utf-8"))
            bp_sg = bp["definitions"]["subgraphs"][0]
            assert bp_sg["name"] == T2I_WASH_SG_NAME and bp_sg["id"] == sg["id"], \
                "洗底蓝图应同名同 uuid(SeedVR2 制)"
            strip = lambda d: {k: v for k, v in d.items() if k != "id"}  # noqa: E731
            assert strip(json.loads(json.dumps(sg))) == strip(json.loads(json.dumps(bp_sg))), \
                f"{name}: 洗底蓝图 ↔ 宿主子图定义漂移(恒等定义纪律)"
        for banned_name in ("i2i", "edit"):
            assert not [n for n in GRAPHS[banned_name]["nodes"]
                        if n["type"] == "Image Comparer (rgthree)"], \
                f"{banned_name}: 对比件仅 t2i(用户令只点 t2i)"

    def test_edit_has_no_tail(self):
        graph = GRAPHS["edit"]
        hits = [n["id"] for n in graph["nodes"]
                if str(n["type"]).startswith("SeedVR2")]
        assert hits == [], \
            f"edit: 主图应零 SeedVR2 尾档件(用户令只点 t2i+i2i),得 {hits}"

    def test_quickref_guide_line(self):
        """坑5 文案锁:速查卡注明分辨率适配指引(方案2 手动旁路裁定,不加自动判断件)。
        i2i 组装用途轮起 402 双异文,指引行住长文 wvn.text(_md_note_text 随迁)。"""
        for name in ("qi21", "i2i"):
            note = next(n for n in GRAPHS[name]["nodes"] if n["id"] == 402)
            text = _md_note_text(note)
            assert "放大尾档适合 1MP 档(道具/人脸/自由)" in text \
                and "4.2MP≈纯插值建议旁路" in text, \
                f"{name}: 速查卡缺放大尾档分辨率适配指引行(㉕ 裁定文案)"
            assert "框选⑤组框 Ctrl+B" in text, \
                f"{name}: 速查卡缺 Ctrl+B 整组旁路指引"


# ── 6g-2. Gem 分块超分尾档契约 v2(1119 用户令:照抄 t2i-皮肤-超分.json「磨皮后续」
# 组结构,只换配方值——零独立加载器(CLIP/VAE/UNET 全吃主链 [1][2][3])+
# SamplerCustomAdvanced 新式采样(RandomNoise+BasicGuider+KSamplerSelect+ManualSigmas
# 官方8步σ表)+零守卫三件(GemTiledUpscale 自管分辨率,4MP 大块=皮肤件防双头①口径);
# 配方=turbo r178@1.0→restore@1.0(保真,A弹定值)+C 句(通用还原)+4K 帽 8.25MP+
# blend_band 64(R4 抗双影);出口接既有 SaveImage[504] 道劫语义前缀;SeedVR 整链
# 节点级 mode4 旁路零删可复活;手术脚本 apps/build/scripts/qi21_daojie_gem_v2_1119.py)──

GEM_TAIL_IDS = (8100, 8101, 8102, 8104, 8106, 8107,
                8110, 8111, 8112, 8113, 8114,
                8120, 8121, 8122, 8123, 8124)  # 16 节点(v2 皮肤件 11+P3 alpha 三件+两转换件)
GEM_TAIL_TYPES = {
    8100: "GemTiledUpscale", 8101: "LoraLoaderModelOnly",
    8102: "LoraLoaderModelOnly", 8104: "TextEncodeQwenImage21",
    8106: "VAEDecode", 8107: "GemTiledUpscaleStitch",
    8110: "RandomNoise", 8111: "BasicGuider", 8112: "KSamplerSelect",
    8113: "ManualSigmas", 8114: "SamplerCustomAdvanced",
    8120: "SplitImageWithAlpha", 8121: "JoinImageWithAlpha",
    8122: "ImageScaleToTotalPixels", 8123: "MaskToImage",
    8124: "ImageToMask",
}
# widgets 逐位钉(None=整键省略 widgets_values,防 flatten TypeError);
# 8100=皮肤件 4MP 大块口径+8.25MP 4K 帽;8113=官方 8步σ表(与 turbo r178 配对);
# 8104=C 句(AusBoss 正典骨架+ignoring stray marks 增量,1119 用户裁);
# 8107=keep_colors 1.0/translation/blend_band 64(R4 抗双影)
GEM_TAIL_WIDGETS = {
    8100: [8.25, 4, 256, 32, 64, False],
    8101: ["qwen_image_2.1_turbo_lora_avg_rank_178_bf16.safetensors", 1.0],
    8102: ["qwen-image-2.1-restore.safetensors", 1.0],
    8104: ["Restore and upscale this illustration to ultra-high definition: "
           "remove blur, noise and compression artifacts, recover sharp "
           "natural detail, ignoring stray marks, specks and smudges, "
           "keeping the same composition, people and colors.", "", 0],
    8106: None,
    8107: [1.0, "translation", 64, 0],
    8110: [0, "fixed"],
    8111: None,
    8112: ["euler"],
    8113: ["1.0, 0.978453, 0.95418, 0.926626, 0.89508, 0.845148, "
           "0.704534, 0.414568, 0"],
    8114: None,
    # 1119 P3 alpha 旁路(透明四型拆 alpha→RGB 走 Gem/Mask 放大→回贴;
    # 非透明型 mask 全白回贴=恒等无操作)。8122 megapixels=8.25 与 8100 同帽;
    # 71a4cbd6 两转换件(引擎鸭子型直连 MASK→IMAGE 口会剪枝整条 Gem 链,
    # 8123/8124 显式转换后 8269-8274 全线类型随源槽自洽)
    8120: None,
    8121: None,
    8122: ["lanczos", 8.25, 32],
    8123: None,
    8124: ["red"],
}
# 24 根线逐根钉(8250-8274;模型链从主链 [1] 直取;Mask 走 8123→8122→8124 转换链)
GEM_TAIL_LINKS = (
    (8250, 1, 0, 8101, 0, "MODEL"),
    (8251, 8101, 0, 8102, 0, "MODEL"),
    (8252, 2, 0, 8104, 0, "CLIP"),
    (8253, 3, 0, 8104, 4, "VAE"),
    (8254, 7500, 0, 8120, 0, "IMAGE"),
    (8255, 8100, 0, 8104, 1, "IMAGE"),
    (8256, 8100, 1, 8107, 1, "ITSGEM_TILE_STITCHER"),
    (8257, 8102, 0, 8111, 0, "MODEL"),
    (8258, 8104, 0, 8111, 1, "CONDITIONING"),
    (8259, 8110, 0, 8114, 0, "NOISE"),
    (8260, 8111, 0, 8114, 1, "GUIDER"),
    (8261, 8112, 0, 8114, 2, "SAMPLER"),
    (8262, 8113, 0, 8114, 3, "SIGMAS"),
    (8263, 8104, 2, 8114, 4, "LATENT"),
    (8264, 8114, 0, 8106, 0, "LATENT"),
    (8265, 3, 0, 8106, 1, "VAE"),
    (8266, 8106, 0, 8107, 0, "IMAGE"),
    (8267, 8107, 0, 8121, 0, "IMAGE"),
    (8268, 8120, 0, 8100, 0, "IMAGE"),
    (8269, 8120, 1, 8123, 0, "MASK"),
    (8270, 8122, 0, 8124, 0, "IMAGE"),
    (8272, 8121, 0, 504, 0, "IMAGE"),
    (8273, 8123, 0, 8122, 0, "IMAGE"),
    (8274, 8124, 0, 8121, 1, "MASK"),
)
GEM_TAIL_GROUP_TITLE = "道劫·⑤b·Gem分块超分"


class TestGemTailContract1117:
    """1119 v2+P3 Gem ⑤b 分块超分尾档锚(t2i/i2i 同构,照抄皮肤件「磨皮后续」组
    +alpha 旁路三件):14 节点 type+widgets 逐位、22 根接线逐根、504.images←[8121]
    (alpha 回贴;非透明型恒等)、零独立加载器(MODEL←主链[1]/CLIP←[2]/VAE←[3],
    一份 bf16 驻缓存)、SeedVR 位 mode4(503+子图内四节点,零删可复活)、
    ⑤b 组罩全 14 节点。"""

    def test_gem_nodes_widgets_bitwise(self):
        for name in ("qi21", "i2i"):
            nodes = _nodes(GRAPHS[name])
            for nid in GEM_TAIL_IDS:
                n = nodes[nid]
                assert n["type"] == GEM_TAIL_TYPES[nid], \
                    f"{name}: [{nid}] 应 {GEM_TAIL_TYPES[nid]},得 {n['type']}"
                assert n.get("mode", 0) == 0, \
                    f"{name}: [{nid}] 应 mode0 常开(Gem ⑤b 在役),得 {n.get('mode')}"
                if GEM_TAIL_WIDGETS[nid] is None:
                    assert "widgets_values" not in n, \
                        f"{name}: [{nid}] 应整键省略 widgets_values(null=flatten TypeError)"
                else:
                    assert n["widgets_values"] == GEM_TAIL_WIDGETS[nid], \
                        f"{name}: [{nid}] widgets 漂移,得 {n.get('widgets_values')}"
                assert "widgets_values_named" not in n, \
                    f"{name}: [{nid}] 不得带 named(源件 r128/qwen21\\ 假名覆盖陷阱)"

    def test_gem_wiring_and_save_rewire(self):
        for name, old_link in (("qi21", 205), ("i2i", 204)):
            graph = GRAPHS[name]
            nodes, links = _nodes(graph), _links(graph)
            got = {l[0]: tuple(l) for l in graph["links"] if 8250 <= l[0] <= 8274}
            assert got == {l[0]: l for l in GEM_TAIL_LINKS}, \
                f"{name}: 8250-8274 接线漂移,得 {got}"
            assert old_link not in links, \
                f"{name}: 旧线 {old_link}([503]→[504]) 应已摘除"
            assert _input_src(nodes, links, SVR2_SAVE, "images") == 8121, \
                f"{name}: [504].images 应接 [8121] alpha 回贴产物(1119 P3)"
            want_prefix = SVR2_SAVE_PREFIX if name == "qi21" else SVR2_SAVE_PREFIX_I2I
            assert nodes[SVR2_SAVE]["widgets_values"] == ["自动", want_prefix, ""], \
                f"{name}: [504] 前缀应 {want_prefix!r}(1119 道劫语义正名)"

    def test_gem_loader_stack_isolated(self):
        """1119 v2 用户令:照抄皮肤件磨皮后续组=零独立加载器(独立 UNET/CLIP/VAE
        全退役)。8101(turbo).model←主链[1] bf16;8102(restore).model←8101;
        8104 CLIP←[2] 主TE;8104/8106 VAE←[3] 主VAE——一份权重驻缓存直接力。"""
        for name in ("qi21", "i2i"):
            graph = GRAPHS[name]
            nodes, links = _nodes(graph), _links(graph)
            assert _input_src(nodes, links, 8101, "model") == 1, \
                f"{name}: [8101].model 应←主链[1](1119 v2 零独立加载器)"
            assert _input_src(nodes, links, 8102, "model") == 8101
            assert _input_src(nodes, links, 8104, "clip") == 2, \
                f"{name}: [8104].clip 应←主链[2] 主TE(独立 8114 退役)"
            assert _input_src(nodes, links, 8104, "vae") == 3, \
                f"{name}: [8104].vae 应←主链[3] 主VAE(独立 8115 退役)"
            assert _input_src(nodes, links, 8106, "vae") == 3
            # 8120-8122=1119 P3 alpha 三件在役勿误判;真退役的是守卫/独立加载器/老采样段
            for gone in (8108, 8109, 8115, 8116, 8117, 8118, 8119):
                assert gone not in nodes, f"{name}: 旧⑤b节点 [{gone}] 应已删除(v2)"

    def test_seedvr_chain_bypassed_but_present(self):
        """SeedVR 位 mode4:顶层宿主 [503]+子图内四节点(type 不变=零删可复活;
        复活三步=mode 回 0+重建 [503]→[504] 线顶替 8236+重跑双胞胎)。"""
        for name in ("qi21", "i2i"):
            graph = GRAPHS[name]
            nodes = _nodes(graph)
            assert nodes[SVR2_UP].get("mode") == 4, \
                f"{name}: [503] 应节点级 mode4(1117 Gem 接棒,SeedVR 旁路),得 {nodes[SVR2_UP].get('mode')}"
            sgD = next(sg for sg in _sgs(graph) if sg["name"] == UP4["D"]["name"])
            dn = _sg_nodes(sgD)
            for nid, cls in ((SVR2_DIT, "SeedVR2LoadDiTModel"),
                             (SVR2_VAE, "SeedVR2LoadVAEModel"),
                             (7401, "SeedVR2VideoUpscaler"), (7402, "PrimitiveInt")):
                assert dn[nid]["type"] == cls and dn[nid].get("mode") == 4, \
                    f"{name}: SeedVR 子图 [{nid}] 应 {cls}/mode4,得 {dn[nid]['type']}/{dn[nid].get('mode')}"

    def test_gem_group_covers_exactly(self):
        for name in ("qi21", "i2i"):
            graph = GRAPHS[name]
            grp = [g for g in graph["groups"] if g.get("title") == GEM_TAIL_GROUP_TITLE]
            assert len(grp) == 1, f"{name}: ⑤b 组框应恰 1 枚,得 {[g.get('title') for g in graph['groups']]}"
            g = grp[0]
            assert "mode" not in g, f"{name}: ⑤b 组框不得带 mode(默认激活)"
            bx, by, bw, bh = g["bounding"]
            inside = [n["id"] for n in graph["nodes"]
                      if bx <= n["pos"][0] and by <= n["pos"][1]
                      and n["pos"][0] + n["size"][0] <= bx + bw
                      and n["pos"][1] + n["size"][1] <= by + bh]
            assert sorted(inside) == sorted(GEM_TAIL_IDS), \
                f"{name}: ⑤b 组框应恰罩 11 新节点,得 {sorted(inside)}"


# ── 6h. 超分四法宿主母线契约(1017up4 接线役;prd R1-R3;手术脚本
# qi21_upscale_subgraph_1017.py=S2 唯一写点;S1 旁路直通探针 GREEN
# 在案 research/s1-probe-result.md)──────────────────────────────────


class TestUpscaleFourWays1017:
    """四宿主串联母线锚(design §1):源([5]/[509])→A→B→C→D([503] 原位收装)
    →[504](+t2i [505]);每件四信号扇出(MODEL/positive/negative/VAE);
    **至多一激活不变量**(默认态:t2i 四宿主+[504]+[505] 全 4=零激活;
    i2i 仅 D=0;用户换法=Ctrl+B 现法宿主+解除目标法,恰一激活——「至多一」
    而非「恰一」,t2i 默认零激活不自红);seed 单源 PrimitiveInt(0,fixed)×4;
    宿主 widgets=蓝图 sg.widgets 同序镜像;边界 IO linkIds 全登记(§零铁律)。"""

    def test_four_hosts_present_with_mirror_widgets(self):
        for name in ("qi21", "i2i"):
            graph = GRAPHS[name]
            nodes = _nodes(graph)
            for t in "D":
                sg = next(s for s in _sgs(graph) if s["name"] == UP4[t]["name"])
                host = nodes[UP4[t]["host"][name]]
                assert host["type"] == sg["id"] and \
                    host["properties"]["subgraph"] == sg["id"], \
                    f"{name}: {t} 宿主 [{host['id']}] 应挂钩定义"
                assert host["title"] == UP4_TITLE[t], \
                    f"{name}: {t} 宿主 title 应 {UP4_TITLE[t]!r}(镜像三锚),得 {host.get('title')!r}"
                assert host["widgets_values"] == UP4[t]["wv"] == sg["widgets"], \
                    f"{name}: {t} 宿主 widgets 应与蓝图同序镜像 {UP4[t]['wv']},得 {host['widgets_values']}"
                # 槽序镜像:宿主 inputs 名序=定义 inputs 名序
                assert [i["name"] for i in host["inputs"]] == [i["name"] for i in sg["inputs"]], \
                    f"{name}: {t} 宿主槽序应镜像定义(design §2.1 边界声明序)"

    def test_bus_topology_and_signals(self):
        for name in ("qi21", "i2i"):
            graph = GRAPHS[name]
            nodes, links = _nodes(graph), _links(graph)
            spec = UP4_BUS_SRC[name]
            # 1022 洗底:t2i/i2i 母线同插 [7500];1108 二采退役撤 [8100] 段
            chain = [spec["src"], T2I_WASH_HOST, UP4["D"]["host"][name]]
            for a, b in zip(chain, chain[1:]):
                got = [l for l in graph["links"] if l[1] == a and l[2] == 0
                       and l[3] == b and l[4] == 0 and l[5] == "IMAGE"]
                assert len(got) == 1, \
                    f"{name}: 母线 [{a}]:0→[{b}]:0 应恰一 IMAGE 线,得 {got}"
            # 1018 终版:B 删——model/pos/neg/vae 四槽扇出随宿主出册(回潮即红)
            # D 出扇出:1117 Gem ② 接棒摘 [503]→[504] 线(t2i 205/i2i 204)——
            # t2i 只余对比件 207,i2i 清空(2K 存盘改吃 Gem [8120])
            dl = nodes[UP4["D"]["host"][name]]["outputs"][0]["links"]
            want = [207] if name == "qi21" else []
            assert sorted(dl) == sorted(want), \
                f"{name}: D 宿主出扇出应 {want}(1117 摘 205/204 后),得 {dl}"

    def test_at_most_one_active_invariant_and_defaults(self):
        """至多一激活不变量+默认态锚(design §7 #8:写成「恰一」会在 t2i 默认
        零激活态自红,故上位断言=至多一;默认态另行钉死)。
        2021 组级开关令(i2i):⑤组组级 mode4=单点开关;1117 Gem ② 接棒令:
        [503] 升节点级 mode4(零删可复活,复活=mode 回 0+重建 [503]→[504] 线),
        [504] 常开 mode0(改吃 Gem [8120])——激活判定用「有效 mode」:节点
        mode0 且整体落入 mode4/2 组框内=被组旁路(与引擎前端组模式同语义)。"""

        def _eff_mode(graph: dict, nodes: dict, nid: int) -> int:
            n = nodes[nid]
            m = n.get("mode", 0)
            if m != 0:
                return m
            x, y = n["pos"]
            w, h = (n.get("size") or [0, 0])
            for g in graph.get("groups", []):
                if g.get("mode") in (2, 4):
                    bx, by, bw, bh = g["bounding"]
                    if bx <= x and by <= y and x + w <= bx + bw and y + h <= by + bh:
                        return g["mode"]
            return m

        for name in ("qi21", "i2i"):
            graph = GRAPHS[name]
            nodes = _nodes(graph)
            active = [t for t in "D"
                      if _eff_mode(graph, nodes, UP4[t]["host"][name]) == 0]
            assert len(active) <= 1, \
                f"{name}: 四宿主至多一激活(换法=Ctrl+B 现法+解除目标法),得激活 {active}"
            if name == "qi21":
                # 2018 用户新令「⑤超分尾档·2K 默认不生效」:D 宿主+[504] 默认整组
                # 旁路(⑤组框=Ctrl+B 语义载体;要 2K=框选 Ctrl+B);推翻同日早前
                # 「D 在役为唯一默认」口径(1023 用户令组级化:⑤组挂 mode4,[503]/[504] 常开)
                assert active == [], \
                    f"qi21: 默认=零激活(2018 尾档默认旁路令),得 {active}"
                grp5 = next(g for g in graph["groups"]
                            if g["title"].startswith(SVR2_GROUP_TITLE))
                assert grp5.get("mode") == 4 and nodes[SVR2_SAVE]["mode"] == 0 \
                    and nodes[UP4["D"]["host"][name]]["mode"] == 4 \
                    and nodes[SVR2_CMP]["mode"] == 4, \
                    "qi21: ⑤组组级旁路(mode4)+[503] 节点级 mode4(1117 Gem ② 接棒,SeedVR 零删可复活);" \
                    "[504] 常开 mode0(改吃 Gem [8120]);[505] 对比件维持节点 mode4(生成路安全)"
            else:
                # 2021 用户令「分组旁路,不逐节点旁路」:i2i ⑤组升组级 mode4 单点
                # 开关,[503]/[504] 节点常开——手改一处即切整组
                assert active == [], \
                    f"i2i: 默认=零激活(⑤组组级旁路,2021 组级开关令),得 {active}"
                grp5 = next(g for g in graph["groups"]
                            if g["title"].startswith(SVR2_GROUP_TITLE))
                assert grp5.get("mode") == 4 and nodes[SVR2_SAVE]["mode"] == 0 \
                    and nodes[UP4["D"]["host"][name]]["mode"] == 4, \
                    "i2i: ⑤组组级旁路(mode4)+[503] 节点级 mode4(1117 Gem ② 接棒);" \
                    "[504] 常开 mode0(改吃 Gem [8120])"

    def test_seed_single_source_primitives_and_io_link_ids(self):
        """seed 单源锚(design §7 #7):四定义内 PrimitiveInt(7101/7204/7302/7402)
        [0,"fixed"] 由边界 seed 槽喂,扇出恰内部采样件;边界 IO linkIds 全登记
        (§零铁律;widget 型槽同判——AGP 判据=test_subgraph_io_link_ids_registered)。"""
        seed_ids = {"D": 7402}   # 1018 终版:B(7204)/A(7101)/C(7302) 全删
        for name in ("qi21", "i2i"):
            graph = GRAPHS[name]
            for t in "D":
                sg = next(s for s in _sgs(graph) if s["name"] == UP4[t]["name"])
                i_links = _sg_links(sg)
                seed = _sg_nodes(sg)[seed_ids[t]]
                assert seed["type"] == "PrimitiveInt" and \
                    seed["widgets_values"][:2] == [0, "fixed"], \
                    f"{name}/{t}: [{seed_ids[t]}] seed 单源应 0/fixed"
                val_in = next(i for i in seed["inputs"] if i["name"] == "value")
                seed_l = i_links[val_in["link"]]
                assert seed_l["origin_id"] == -10 and \
                    sg["inputs"][seed_l["origin_slot"]]["name"] == "seed", \
                    f"{name}/{t}: seed 单源应吃边界 seed 槽(首位)"
                for io in [*sg["inputs"], *sg["outputs"]]:
                    assert io.get("linkIds"), \
                        f"{name}/{t}: IO 槽 {io['name']} linkIds 应登记(§零铁律)"
                    reg_in = {lid: i for i, s in enumerate(sg["inputs"])
                              for lid in (s.get("linkIds") or [])}
                    for lid in io["linkIds"]:
                        if lid not in i_links:
                            continue
                        l = i_links[lid]
                        if l["origin_id"] == -10:
                            assert reg_in[lid] == l["origin_slot"], \
                                f"{name}/{t}: 入口线 {lid} 登记槽位不一致"
                        if l["target_id"] == -20:
                            assert io in sg["outputs"], \
                                f"{name}/{t}: 出口线 {lid} 应登记在 outputs"

    def test_upscale_defs_identical_across_workflows(self):
        """一法一蓝图锚两件:四定义在 t2i 与 i2i 逐字全等(canonical-除-id;
        §3.5 统一 cfg=1/euler/simple 的直接收益——两件宿主 widgets 逐字相等)。"""
        import copy as _copy

        def canon(sg: dict) -> str:
            sg = _copy.deepcopy(sg)
            sg.pop("id", None)
            sg.pop("state", None)
            sg.setdefault("category", "漫影")
            links = sorted(sg.get("links", []),
                           key=lambda l: (l["origin_id"], l["origin_slot"], l["target_id"],
                                          l["target_slot"], l["type"], l["id"]))
            lid = {l["id"]: i for i, l in enumerate(links)}
            sg["links"] = [{**l, "id": lid[l["id"]]} for l in links]
            for io in ("inputs", "outputs"):
                for s in sg.get(io, []):
                    s["linkIds"] = sorted(lid.get(x, x) for x in (s.get("linkIds") or []))
            for n in sg["nodes"]:
                for i in n.get("inputs", []):
                    if i.get("link") is not None:
                        i["link"] = lid.get(i["link"], i["link"])
            return json.dumps(sg, ensure_ascii=False, sort_keys=True, separators=(",", ":"))

        for t in "D":
            a = next(s for s in _sgs(GRAPHS["qi21"]) if s["name"] == UP4[t]["name"])
            b = next(s for s in _sgs(GRAPHS["i2i"]) if s["name"] == UP4[t]["name"])
            assert canon(a) == canon(b), \
                f"{t}: 定义应 t2i/i2i 全同(§3.5 统一参数前提)"
        for t in "D":
            wa = _nodes(GRAPHS["qi21"])[UP4[t]["host"]["qi21"]]["widgets_values"]
            wb = _nodes(GRAPHS["i2i"])[UP4[t]["host"]["i2i"]]["widgets_values"]
            assert wa == wb == UP4[t]["wv"], \
                f"{t}: 两宿主 widgets 应逐字相等,得 {wa} vs {wb}"


class TestUpscaleBlueprintAnchors1017:
    """4 蓝图 × t2i/i2i 内嵌定义一致性(仿 TestAccelBlueprintAnchors1016):
    canonical-除-id 全等(链接 id 按端点重编;state/last_link_id 出对比面;
    蓝图 sg 恒带 category=漫影,宿主归一后对比)+蓝图根节点 widget/title/
    uuid 指向=宿主面板镜像(镜像三锚)。蓝图真源=施工员产物(1017 接线役引用,
    重抽通道=施工员生成器,勿手改)。"""

    BP = {t: _TESTS_DIR.parent / "my_nodes/subgraphs" / UP4[t]["bp"] for t in "D"}

    def test_four_blueprints_match_hosts(self):
        import copy as _copy
        for t, bp_path in self.BP.items():
            bp = json.loads(bp_path.read_text(encoding="utf-8"))
            bp_sg = bp["definitions"]["subgraphs"][0]
            assert bp_sg["name"] in {UP4[x]["name"] for x in "D"} and \
                bp_sg["category"] == "漫影", f"{t}: 蓝图 name/category 应漫影册"
            for zh in ("qi21", "i2i"):
                wf_sg = next(s for s in _sgs(GRAPHS[zh]) if s["name"] == bp_sg["name"])
                wf_norm = _copy.deepcopy(wf_sg)
                wf_norm["category"] = "漫影"
                assert _canon_up4(wf_norm) == _canon_up4(bp_sg), \
                    f"{zh}/{t}: 蓝图 ↔ 内嵌定义漂移(除 id 外应 canonical 全等)"
                host = next(n for n in GRAPHS[zh]["nodes"]
                            if n.get("properties", {}).get("subgraph") == wf_sg["id"])
                assert bp["nodes"][0]["widgets_values"] == host.get("widgets_values"), \
                    f"{zh}/{t}: 蓝图根节点 widget 应=宿主面板镜像"
                assert bp["nodes"][0]["title"] == host.get("title"), \
                    f"{zh}/{t}: 蓝图根节点 title 应=宿主 title(镜像三锚)"
                assert bp["nodes"][0]["properties"]["subgraph"] == wf_sg["id"], \
                    f"{zh}/{t}: 蓝图根节点应指本宿主定义 uuid"


def _canon_up4(sg: dict) -> str:
    """canonical 归一(除子图 id/state/last_link_id 外全等;链接 id 按端点
    元组重编——嵌入沿用蓝图 id 属同轨常态,重编后仍逐项全等)。"""
    import copy as _copy
    sg = _copy.deepcopy(sg)
    sg.pop("id", None)
    sg.pop("state", None)
    sg.pop("last_link_id", None)
    links = sorted(sg.get("links", []),
                   key=lambda l: (l["origin_id"], l["origin_slot"], l["target_id"],
                                  l["target_slot"], l["type"], l["id"]))
    lid = {l["id"]: i for i, l in enumerate(links)}
    sg["links"] = [{**l, "id": lid[l["id"]]} for l in links]
    for io in ("inputs", "outputs"):
        for s in sg.get(io, []):
            s["linkIds"] = sorted(lid.get(x, x) for x in (s.get("linkIds") or []))
    for n in sg["nodes"]:
        for i in n.get("inputs", []):
            if i.get("link") is not None:
                i["link"] = lid.get(i["link"], i["link"])
    return json.dumps(sg, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _input_src(nodes: dict, links: dict, nid: int, slot_name: str) -> int:
    n = nodes[nid]
    inp = next(i for i in n["inputs"] if i.get("name") == slot_name)
    return links[inp["link"]][1]


def _link_of(nodes: dict, links: dict, nid: int, slot_name: str) -> int:
    n = nodes[nid]
    inp = next(i for i in n["inputs"] if i.get("name") == slot_name)
    return inp["link"]


def _links_pid(graph: dict, nid: int) -> int:
    """[nid].images 槽现挂线 id(尾档定位用小件)。"""
    n = next(x for x in graph["nodes"] if x["id"] == nid)
    return n["inputs"][0]["link"]


# ── 6h. qi21-道劫-img2img 契约(1009 用户令:严格经典图生图「0.5~0.7 大结构保留,
# 细节大幅重画(同构图精修、改细节)」区间取中 dn=0.6 + 追令「加速方式用 viggle」
# =模型链挂 v0.3 6step r256 LoRA+KSampler 6 步;pose-edit 先例=扁平自持零子图;
# 与 i2i(满噪参考图编辑)范式分野——denoise<1=低噪尾段起步,off-distribution
# 警示入 Note;生成器 qi21_img2img_build_1009.py+布局求解产物 layout json)──
class TestQi21Img2ImgContract:
    WF = json.loads(IMG2IMG.read_text(encoding="utf-8"))  # 直读文件,不入共享 GRAPHS 表(B4 口径)

    def _n(self, nid: int) -> dict:
        ns = [n for n in self.WF["nodes"] if n["id"] == nid]
        assert len(ns) == 1, f"[{nid}] 应恰 1"
        return ns[0]

    def _src_of(self, nid: int, slot_name: str) -> tuple:
        links = {l[0]: l for l in self.WF["links"]}
        i = next(i for i in self._n(nid)["inputs"] if i["name"] == slot_name)
        assert i["link"] is not None, f"[{nid}].{slot_name} 应接线"
        l = links[i["link"]]
        return (l[1], l[2])

    def test_flat_census_and_banned_types(self):
        """扁平零子图+显式底图 VAEEncode;禁止用空潜充当经典图生图底图。"""
        assert self.WF["definitions"]["subgraphs"] == [], "本件应扁平零子图(pose-edit 先例)"
        from collections import Counter
        c = Counter(n["type"] for n in self.WF["nodes"])
        want = Counter({
            "UNETLoader": 1, "CLIPLoader": 1, "VAELoaderKJ": 1, "LoadImage": 1,
            "ImageScaleToTotalPixels": 1, "PrimitiveStringMultiline": 1,
            "MyQi21DaojieBase": 1, "MyQi21PromptAssembly": 1, "easy showAnything": 1,
            "TextEncodeQwenImage21": 1, "QwenImage21Cache": 1, "KSampler": 1,
            "LoraLoaderModelOnly": 1, "VAEEncode": 1, "VAEDecode": 1, "SaveImage": 1, "MarkdownNote": 1,
        })
        assert c == want, f"census 漂移(应恰 17 件):{dict(c)}"
        for banned in ("MyQi21SpeedSelect", "EmptyLatentImage",
                       "ComfySwitchNode", "SplitSigmas", "SamplerCustomAdvanced"):
            assert banned not in c, f"禁件在场:{banned}"
        assert not any(t.startswith("T8QwenImage21") for t in c), "Fun-Acc T8 禁件在场"

    def test_sampler_anchor_viggle6_dn06(self):
        """[7]=viggle 6 步/cfg1/euler/simple/denoise 0.6(1009 追令 viggle 加速;
        dn<1 语义=低噪尾段起步,警示入 Note;面板=widget 直调)。"""
        w = self._n(7)["widgets_values"]
        assert self._n(7)["type"] == "KSampler"
        # 1016 用户令统一 viggle 恒 9 步(测试名留史防并行收据漂移;dn0.6 语义随 Note)
        assert (w[2], w[3], w[4], w[5], w[6]) == (9, 1, "euler", "simple", 0.6), \
            f"[7] 应=viggle9步/cfg1/euler/simple/dn0.6,得 {w}"
        named = self._n(7)["widgets_values_named"]
        names = ("seed", "control_after_generate", "steps", "cfg", "sampler_name", "scheduler", "denoise")
        assert named == dict(zip(names, w)), "采样器按名/按位存值必须一致,避免重新加载恢复旧参数"

    def test_viggle_lora_chain(self):
        """模型链 [1]→[9]Cache→[7011]viggle LoRA→[7];LoRA=v0.3 6step r256 官方件
        strength 1.0(同 i2i viggle 支路口径,1002 衔接批㉔)。"""
        lw = self._n(7011)["widgets_values"]
        assert self._n(7011)["type"] == "LoraLoaderModelOnly"
        assert lw[0] == "Qwen-Image-2.1-viggle-turbo-v0.3-6step-lora-r256.safetensors" \
            and lw[1] == 1.0, f"[7011] viggle LoRA 锚漂移:{lw!r}"
        assert self._src_of(7011, "model") == (9, 0), "LoRA 应接 Cache 之后"
        assert self._src_of(9, "model") == (1, 0)

    def test_latent_from_te_image1(self):
        """经典 img2img 必须编码底图;TE.latent 只是匹配尺寸的全零潜码。"""
        encoder_id, encoder_slot = self._src_of(7, "latent_image")
        assert self._n(encoder_id)["type"] == "VAEEncode" and encoder_slot == 0, \
            "低 denoise 采样必须从底图 VAEEncode 起步,不能使用 TE 的空潜"
        assert self._src_of(encoder_id, "pixels") == (16, 0), "底图像素必须取预缩后的 image_1"
        assert self._src_of(16, "image") == (10, 0), "底图必须追溯到 LoadImage"
        assert self._src_of(encoder_id, "vae") == (3, 0), "底图编码与参考编码/解码共用 CPU FP32 VAE"
        assert self._n(4015)["outputs"][2].get("links") in (None, []), "TE 空潜输出不得残留采样边"
        assert self._src_of(7, "positive") == (4015, 0) and self._src_of(7, "negative") == (4015, 1)
        assert self._src_of(7, "model") == (7011, 0), "model 应经 [7011] viggle LoRA"

    def test_te_single_reference_and_negative_wired(self):
        """image_1=底图(预缩后);image_2 恰空接(Autogrow min0 单参考);装配负面词
        真接 negative_prompt(i2i 空置位本件接通;cfg=1 下数学不参与=官方路径口径)。"""
        te = self._n(4015)
        assert te["widgets_values"][2] == 0, "TE resolution 应=0(不重采样)"
        ins = {i["name"]: i for i in te["inputs"]}
        assert ins["images.image_2"]["link"] is None, "image_2 应恰空接"
        assert self._src_of(4015, "clip") == (2, 0)
        assert self._src_of(4015, "vae") == (3, 0)
        assert self._src_of(4015, "images.image_1") == (16, 0), "image_1 应=预缩后底图"
        assert self._src_of(4015, "prompt") == (4011, 0), "prompt 应=装配全文"
        assert self._src_of(4015, "negative_prompt") == (4011, 1), \
            "negative_prompt 应=装配负面词(负面真接线)"

    def test_assembly_truth_interlock(self):
        """装配三段(指令+BASE+锁层A):锁层A=qi21_bases.json 真源热读互锁(1004 集中化令);
        BASE←[4010] 型底座;主体句←[400] 精修指令;[28] 装配预览在链。"""
        asm = self._n(4011)
        truth = json.loads(BASES_JSON.read_text(encoding="utf-8"))["art_style_base"]["positive_text"]
        assert asm["widgets_values"][1] == truth, "锁层A全文应=qi21_bases.json 真源(热读互锁)"
        assert self._src_of(4011, "BASE") == (4010, 0)
        assert self._src_of(4011, "主体句") == (400, 0)
        assert "构图" in asm["widgets_values"][0], "主体句默认应=描述性精修指令(非编辑指令)"
        assert self._src_of(28, "anything") == (4011, 0), "[28] 装配预览应挂装配全文"

    def test_loaders_save_and_preset(self):
        assert self._n(1)["widgets_values"][0] == "qwen_image_2.1_bf16.safetensors"
        assert self._n(2)["widgets_values"][0] == "qwen3vl_8b_bf16_heretic.safetensors"
        assert self._n(3)["widgets_values"][0] == "texture_fix_vae_for_qwen_image_2.1_bf16.safetensors"  # 1018 全域单 VAE
        assert self._n(8)["widgets_values"] == ["QI21道劫精修_"], "保存前缀应=QI21道劫精修_"
        assert self._n(16)["widgets_values"][1] == 1.5, "画布预缩应=1.5MP(同 i2i)"

    def test_note_documents_paradigm(self):
        """Note 要点锁:范式分野/denoise 档位表/加速档禁因/负面真接/真源口径。"""
        note = self._n(402)["widgets_values"][0]
        for tok in ("同构图精修", "0.5~0.7", "0.6", "off-distribution", "低噪尾段",
                    "image_2", "negative_prompt", "cfg=1", "qi21_bases.json",
                    "viggle-turbo-v0.3-6step", "strength 1.0", "参考图编辑",
                    "qi21_img2img_build_1009.py"):
            assert tok in note, f"Note 缺要点:{tok!r}"


class TestHighQualityTrunk:
    """1106 HQ 主干件三层锁(蓝图/画布/api)。"""
    CASES = [
        ("QwenImage2.1/1_文生图/qi21-道劫-t2i.json", "e7b9d4a2"),
        ("QwenImage2.1/2_图生图/qi21-道劫-i2i.json", "b3f5a1c2"),
        ("QwenImage2.1/2_图生图/qi21-edit.json", "7b1f3a92"),
    ]
    API_CASES = [
        ("QwenImage2.1/1_文生图/qwen21-道劫-t2i-api.json", ["1", 0]),
        ("QwenImage2.1/2_图生图/qwen21-道劫-i2i-api.json", ["9", 0]),
    ]
    def test_canvas_trunk(self):
        for rel, prefix in self.CASES:
            g = json.loads((_IMG_DIR / rel).read_text(encoding="utf-8"))
            sg = next(x for x in g["definitions"]["subgraphs"] if x.get("name") == "道劫·加速子图")
            hq = next(n for n in sg["nodes"] if n["id"] == 7100)
            assert hq["widgets_values"] == ["High quality.safetensors", 0.3], rel
            ml = {l["origin_id"]: l["target_id"] for l in sg["links"]
                  if isinstance(l, dict) and l.get("type") == "MODEL" and l["origin_id"] in (-10, 7100, 7034)}
            assert ml.get(-10) == 7100 and ml.get(7100) == 7034, f"{rel}: {ml}"
    def test_api_trunk(self):
        for rel, unet_ref in self.API_CASES:
            g = json.loads((_IMG_DIR / rel).read_text(encoding="utf-8"))["graph"]
            assert "7:7100" not in g  # 1106 双旁路:HQ 出模


class TestCountAnchor:
    def test_qwen21_dir_exactly_seventeen(self):
        files = sorted(p.name for p in (_IMG_DIR / "QwenImage2.1").rglob("*.json"))
        assert files == [
            "Qwen21-Turbo-9步-全功能.json",
            "image_qwen_image_2_1_background_removal.json",
            "image_qwen_image_2_1_image_edit.json",
            "image_qwen_image_2_1_t2i.json",
            "qi21-bfs-换头.json",
            "qi21-edit.json",
            "qi21-局部重绘.json",
            "qi21-道劫-i2i.json",
            "qi21-道劫-img2img.json",
            "qi21-道劫-t2i.json",
            "qi21-道劫-人物姿势.json",
            "qi21-道劫-换脸-局部重绘.json",
            "qwen21-charcard-t2i.json",
            "qwen21-daotu-rgba-t2i.json",
            "qwen21-multiref-edit.json",
            "qwen21-pose-edit.json",
            "qwen21-sanlian-t2i.json",
            "qwen21-t2i-seedvr2.json",
            "qwen21-t2i.json",
            "qwen21-titlecard-t2i.json",
            "qwen21-道劫-i2i-api.json",
            "qwen21-道劫-t2i-api.json",
            "qwen21_Gem_Face_zoom_V1.json",
            "skill姿态图放大-扩展整合.json",
            "t2i-无审查-超分.json",
            "t2i-皮肤-超分.json",
            "t2i-通用.json",
            "全能图片编辑-官方PE.json",
            "全能文生图-官方PE.json",
            "官方-fisher-pose-无限姿势.json",
            "社区-VNCCS姿势-PoseStudio.json",
            "社区-VNCCS姿势-edit.json",
            "社区-VNCCS姿势-t2i.json",
            "社区-四合一换装捏人-Goohai.json",
            "社区-局部换脸天花板-Dapao.json",
            "社区-无审查直出-t2i.json",
            "社区-漫画页角色重绘-paralaif.json",
            "编辑生图整合-TE.json",
            "道劫-摆姿-fisher.json",
            "道劫-角色设定卡-i2i.json",
            "道劫-角色设定卡-t2i.json",
        ], f"QwenImage2.1 应恰 40 件(1124 社区-漫画页角色重绘-paralaif 入库 3_社区模板 10→11——他会话提交 a533f740[PreviewAny 接线修复+6步 v0.3 LoRA+全页模式旁路 manga_panel.pt 缺件];花名册 39→40 代属主补锚[1124 用户令「1 你来做吧」];现分夹实数:0_官方模板 3+1_文生图 10+2_图生图 8+3_社区模板 11+4_姿势编辑 5+5_角色设定卡 3;1113 道劫-角色设定卡 Qwen 版孪生件入库 1_文生图 37→38,双引擎同底框;1112 五夹改名役勘正:1111 Dapao 入库名单已随 37 件,文案数字 36 系欠账;1111 社区-局部换脸天花板-Dapao 入库[B站炮老师 BV1qHWt6NEsU 解构役,BFS 官方骨架+炮氏参数面板/贴回融合封装,API 实弹 PASS 150s;社区存档≠在役,自研换脸域仍以 qi21-bfs-换头/qi21-道劫-换脸-局部重绘 为正;依赖 Dapao-Toolbox(夸克超前版在引擎,GitHub 滞后暂缓纳册)+Impact-Subpack(已纳册)]);1109h t2i-无审查-超分 派生入库[皮肤件组合件克隆+NSFW双LoRA默认旁路+1024²空潜];1109g 官方-viggle 两参照件出库[用户令清理,1008 参照役的历史使命毕,产线 viggle 腿已固化道劫三件+皮肤件尾档];1109d ItsGem怼脸放大入库 qwen21_Gem_Face_zoom_V1.json[2_图生图 7→8];1109b 社区-无审查直出-t2i 入库;1109 t2i-通用入账补账[并行役开件];分夹实数:0_官方模板 3+1_文生图 10+2_图生图 8+3_社区模板 10+4_姿势编辑 5+5_角色设定卡 3(1113 开夹:道劫-角色设定卡+charcard 自 1_文生图 归位,纯移位 38 恒);1108 用户令统一姿势编辑域,五件姿势件归位 4_姿势编辑——自 2_图生图 迁 qi21-道劫-人物姿势/qwen21-pose-edit/官方-fisher-pose-无限姿势/道劫-摆姿-fisher、自 3_社区模板 迁 VNCCS姿势-PoseStudio,文件名不变纯移位;1108 道劫人物姿势开件+VNCCS姿势三件入库 29→33=17 自研含BFS换头/局部重绘+3 官方模板+3 官方参照+9 社区含VNCCS三件+1 charcard改造件(此前 29 名单欠录,归位役一并补账);1107 Goohai 四合一换装捏人入库 28→29(并行役,社区第6件);1025 charcard 角色卡件入库 26→27(CharacterCardStudio 官方一键卡改造件,v1 Turbo加速段被实弹否决改 v2=引导图接线+clip bug修正+原生采样段=修复B配方);1023 局部重绘入库25→26;1023 BFS更名qi21-bfs-换头.json（25件不变）;1022 BFS入库24→25;1019 图生图·画风转换役新增 qwen21-道劫-i2i-api.json 桥格式件(qi21-道劫-i2i.json 展平,build --target i2i 生成)23→24;1015 改名役:qwen21-daojie-t2i.json→qwen21-道劫-t2i-api.json(桥格式件统一 -api.json 口径);1014 收尾役代迁:qwen21-daojie-t2i 入库 22→23(并行侧 10-10 入库未随账,6a460a67);前账 1010 道劫-摆姿-fisher 自研产线件入库 21→22;前账 Fisher-Pose 官方参照件入库 20→21,前账:1009 用户新令 qi21-道劫-img2img 入库 19→20/1008 Viggle 官方两件 17→19/10-02 自研扩批五件 12→17),得 {files}"

    def test_official_templates_upstream_identical(self):
        """官方三件须与 Comfy-Org/workflow_templates 上游逐字节一致(官方件零改动铁律)。
        哈希=09-23 自上游 raw 拉取件烙印(t2i/edit 两件与研究档存档逐字节一致,
        background_removal 为当日新收);上游更新时重拉重烙并记台账。"""
        import hashlib
        pinned = {
            "image_qwen_image_2_1_t2i.json":
                "737ce0400bdca139108b6c88b033c0cd8b40dba5b1ca5c3495872ee3824471e3",
            "image_qwen_image_2_1_image_edit.json":
                "25b9f329e26331c31318dd8f42d64b387e5bf4b786fe890a6ef159e60519f8ee",
            "image_qwen_image_2_1_background_removal.json":
                "2e7b22f9040a59eabcad59a7af8ceaa0e69844fc5fd078723e0b743633caed9a",
        }
        for name, sha in pinned.items():
            p = _IMG_DIR / "QwenImage2.1" / "0_官方模板" / name
            assert p.exists(), f"官方模板缺失:{name}"
            actual = hashlib.sha256(p.read_bytes()).hexdigest()
            assert actual == sha, f"官方件被改动或上游漂移:{name}({actual})"

    K2_AUTHOR_ARCHIVE_SHA256 = {
        "1_文生图/K2-双采极清生图-高级采样版.json":
            "b9968b0ecbe55cbf9116dc6ac70c9058698820f8888439e50b83b36b5059248b",
        "3_改图/K2-图像编辑-V2.json":
            "9a159d1cdaacf4af31b7fd4dff6bc7a6cc9724cf106538ec38cba7a5644d723d",
        "3_改图/K2-局部重绘修复.json":
            "f710d351328bf3300d02d1f9eafa5041ba7fb6e97abea972ba0a28b08be3135b",
        "3_改图/K2-自动遮罩抠图.json":
            "488973c58fc010d5f487f669b4f7205deafdd577e6edae51f042827a8c0473b3",
    }

    def test_k2_author_archives_match_imported_bytes(self):
        import hashlib
        for name, sha in self.K2_AUTHOR_ARCHIVE_SHA256.items():
            path = K2_DIR / name
            assert path.is_file(), f"Krea2 作者存档缺失: {name}"
            assert hashlib.sha256(path.read_bytes()).hexdigest() == sha, name

    def test_k2_dir_unchanged_36(self):
        files = {p.relative_to(K2_DIR).as_posix() for p in K2_DIR.rglob("*.json")}
        # 0102 +1:K2-全方位美学-四段链(Aiden_0 社区件本地化改造,非逐字节存档,不入 K2_AUTHOR_ARCHIVE_SHA256)
        assert len(files) == 41, f"krea2 目录应为原有 36 件 + 4 件作者存档 + 1 件本地化改造件: {sorted(files)}"
        assert len(files.difference(self.K2_AUTHOR_ARCHIVE_SHA256)) == 37


# ── 2026-10-01 B4 吸收件:qwen21-sanlian-t2i 最小锚 ─────────────────────────
# absorbIf 依据=0930 B4 对拍(apps/output/b4-duipai-0930/b4-duipai-report.json
# gates.B_Q3吸收裁定;配方 apps/build/scripts/b4_duipai_plan_0930.md §四门B):
# G1 三格同人 + G2 左正/中侧/右背 认定 → 以 qwen21-t2i 派生三联预设工作流,
# 1536×512 三联模板说明卡+A5 切割警示随档+复用 p2_grid_cut.py 切割口,
# 只仿 TE-MAN 一键三视图设计零拷码。

SANLIAN_GRAPH = json.loads(SANLIAN.read_text(encoding="utf-8"))

# 三联结构模板锚(=K2-多视图.json [50] 结构句;结构 token 非全文逐字——全文
# 逐字锁在 K2 侧,此处锁三联骨架要素+Character 段在场)
SANLIAN_TEMPLATE_TOKENS = (
    "three equal vertical panels",
    "Left panel: full-body front view",
    "Middle panel: full-body side view facing left",
    "Right panel: full-body back view",
    "nothing crossing the divider lines",
    "Character:",
)
SANLIAN_NOTE_TOKENS = (
    "宫格=中间产物,切割后才作参考",   # A5 警示(ask 钦定措辞)
    "p2_grid_cut.py",                 # 切割口引用随档
    "--rows 1 --cols 3",              # 三联切割参数(1 行 3 列)
    "只仿设计,零拷码",               # license 红线随档
)


class TestSanlianContract:
    def test_front_end_format_in_place(self):
        """引擎前端格式必需字段在位(nodes/links/groups;非桥 API 格式——同
        09-23 格式取舍,画布直开为最终裁判)。"""
        for key in ("nodes", "links", "groups"):
            assert key in SANLIAN_GRAPH, f"前端格式必需字段 {key} 缺失"

    def test_skeleton_matches_b4_duipai_graph(self):
        """8 执行节点恰对拍直构图同构(b4_duipai_run_0930.py build_graph 九件
        API 图一一对应):加载器 bf16 三件套逐字 + 空潜 1536×512 直给 +
        KSampler 25步 cfg1 euler simple denoise1(seed fixed)。"""
        nodes = {n["id"]: n for n in SANLIAN_GRAPH["nodes"]}
        want = {1: "UNETLoader", 2: "CLIPLoader", 3: "VAELoader",
                5: "EmptyLatentImage", 6: "TextEncodeQwenImage21",
                7: "KSampler", 8: "VAEDecode", 9: "SaveImage",
                10: "MarkdownNote"}
        got = {n["id"]: n["type"] for n in SANLIAN_GRAPH["nodes"]}
        assert got == want, f"节点 census 应={want}(对拍九件+说明卡),得 {got}"
        assert nodes[1]["widgets_values"] == [UNET_FILE, "default"]
        assert nodes[2]["widgets_values"] == [CLIP_FILE, "qwen_image", "default"]
        assert nodes[3]["widgets_values"] == [VAE_FILE]
        assert nodes[5]["widgets_values"][:3] == [1536, 512, 1], \
            "空潜应 1536×512(3:1 三联,三格各 512×512)直给"
        wv = nodes[7]["widgets_values"]
        assert (wv[1], wv[2], wv[3], wv[4], wv[5], wv[6]) == \
            ("fixed", 25, 1, "euler", "simple", 1), \
            f"KSampler 应 fixed/25步/cfg1/euler/simple/denoise1(官方路径),得 {wv}"

    def test_links_topology(self):
        """9 链拓扑逐字:MODEL←[1];CLIP←[2];VAE←[3] 双扇出([6] 编码与 [8]
        解码);LATENT←[5];positive/negative←[6](cfg=1 负向官方同构占位);
        [7]→[8]→[9]。"""
        got = {(l[1], l[2], l[3], l[4]) for l in SANLIAN_GRAPH["links"]}
        want = {(1, 0, 7, 0), (2, 0, 6, 0), (3, 0, 6, 2), (3, 0, 8, 1),
                (5, 0, 7, 3), (6, 0, 7, 1), (6, 1, 7, 2), (7, 0, 8, 0),
                (8, 0, 9, 0)}
        assert got == want, f"9 链拓扑应={want},得 {got}"

    def test_triptych_template_prefilled(self):
        """[6] prompt 预填三联模板(结构 token 全在场+Character 段)——一键
        三视图:打开即用,换 Character 句即可。"""
        prompt = next(n for n in SANLIAN_GRAPH["nodes"]
                      if n["id"] == 6)["widgets_values"][0]
        for tok in SANLIAN_TEMPLATE_TOKENS:
            assert tok in prompt, f"三联模板缺结构锚 {tok!r}"

    def test_note_carries_a5_warning_and_cut_ref(self):
        """[10] 说明卡:A5 切割警示钦定措辞 + p2_grid_cut.py 切割口(1 行
        3 列)+ license 红线注记,全部随档。"""
        note = next(n for n in SANLIAN_GRAPH["nodes"]
                    if n["id"] == 10)["widgets_values"][0]
        for tok in SANLIAN_NOTE_TOKENS:
            assert tok in note, f"说明卡缺锚 {tok!r}"

    def test_preset_single_purpose_no_extras(self):
        """预设件职责单一:无 ResolutionSelector(宽高直给,对拍发1 口径
        「档位零涉」)/无 PE 改写组/无 RGBA 开关/无子图——通用能力住
        qwen21-t2i.json 母件,本件只做三联。"""
        types = {n["type"] for n in SANLIAN_GRAPH["nodes"]}
        for banned in ("ResolutionSelector", "QwenImage21_T2IPromptRewrite",
                       PE_CLASS, "ComfySwitchNode", "StringConstant"):
            assert banned not in types, f"三联预设件应零 {banned}(职责单一),得 {types}"
        assert "definitions" not in SANLIAN_GRAPH or \
            not SANLIAN_GRAPH["definitions"].get("subgraphs"), "本件无子图(扁平预设)"



def test_prompt_source_single_truth():
    """1005 Step4 退役后:产品侧四件已删,真源=唯一份;装机固定位=随包种子。

    - my_nodes/nodes/ 下四件必须不存在(存在=退役回潮,禁手改产品侧已废止)
    - 真源家四件在位且可解析
    - 装机固定位(Resources/studio-manuals/.../json/)若在,与真源家逐字节一致
      (dev 无安装包时该腿自然跳过——CI 安全)
    """
    import hashlib
    home = _REPO / "apps/frontend/assets/studio-manuals/art_skills/daojie_ink_guofeng/json"
    nodes = _TESTS_DIR.parent / "my_nodes/nodes"  # 产品侧目录(Step4 后四件应不在)
    for name in ("qi21_bases.json", "qi21_strip_lexicon.json",
                 "daojie_lora_stack.json", "daojie_loras.json"):
        src = home / name
        assert src.is_file(), f"真源家缺 {name}"
        json.loads(src.read_text(encoding="utf-8"))
        assert not (nodes / name).exists(), \
            f"产品侧 {name} 仍在:Step4 已退役(改真源家,勿手建产品侧)"
    from pathlib import Path as _P
    fixed = _P("/Applications/漫影工作室.app/Contents/Resources/studio-manuals/art_skills/daojie_ink_guofeng/json")
    if fixed.is_dir():
        for name in ("qi21_bases.json", "qi21_strip_lexicon.json",
                     "daojie_lora_stack.json", "daojie_loras.json"):
            a = hashlib.sha256((home / name).read_bytes()).hexdigest()
            b = hashlib.sha256((fixed / name).read_bytes()).hexdigest()
            assert a == b, f"装机固定位漂移: {name}(重打包或修 extraResources)"


def test_daojie_data_prefers_truth_home(monkeypatch):
    """1004 §十六 Step2:道劫数据四层候选链——dev 环境解析到真源家(json/)。

    _daojie_data 样板(env→dev真源家→引擎家数据位→装机固定位→同目录产物
    兜底)为八件同文件内联(升级五件+三热件,零跨模块 import——spec 直载
    场景相对导入炸的教训);dev 仓内跑测时第二层候选(dev 真源家)即命中,
    同目录产物副本只作装机兜底。
    """
    monkeypatch.delenv("MYSTUDIO_DAOJIE_DATA", raising=False)
    from comfyui.my_nodes.nodes import my_qi21_base
    truth = (_REPO / "apps/frontend/assets/studio-manuals"
             / "art_skills/daojie_ink_guofeng/json" / "qi21_bases.json")
    got = my_qi21_base._daojie_data("qi21_bases.json")
    assert got == truth, f"dev 环境应解析到真源家 {truth},得 {got}"
    assert got.is_file(), f"真源家文件应存在: {got}"


def test_bridge_api_template_style_lora_1019():
    """1019 t2i 桥重展平挂 mikkoani(用户令「按照建议挂」):两桥契约模板 graph[7:7034]
    锁 = STYLE_LORA_FILE × STYLE_LORA_STRENGTH(与六件画布/蓝图同值)。
    缘起:t2i 桥在 1018 挂载役只圈六件时漏了桥模板,跨战役静默缺位至 1019;重展平
    正路 = apps/build/scripts/qwen21_bridge_template_build.py --target t2i(型/档随画布现值)。"""
    for rel in ("1_文生图/qwen21-道劫-t2i-api.json",
                "2_图生图/qwen21-道劫-i2i-api.json"):
        doc = json.loads((_IMG_DIR / "QwenImage2.1" / rel).read_text(encoding="utf-8"))
        node = doc["graph"].get("7:7034")
        assert node is not None and node.get("class_type") == "LoraLoaderModelOnly", \
            f"{rel}: graph[7:7034] 应 LoraLoaderModelOnly,得 {node and node.get('class_type')}"
        inputs = node["inputs"]
        assert inputs.get("lora_name") == STYLE_LORA_FILE, \
            f"{rel}: 桥模板风格件 {inputs.get('lora_name')!r} ≠ {STYLE_LORA_FILE!r}"
        assert inputs.get("strength_model") == STYLE_LORA_STRENGTH, \
            f"{rel}: 桥模板强度 {inputs.get('strength_model')} ≠ {STYLE_LORA_STRENGTH}"


# flatten 内部连带导入的 qi21_i2i_workflow_fire 在导入期读本机引擎清单(机器本机数据);缺件即跳过。
_HAS_ENGINE_MANIFEST = (pathlib.Path.home() / "Library/Application Support/漫影工作室/comfyui/manifest.json").is_file()


@pytest.mark.skipif(not _HAS_ENGINE_MANIFEST, reason="本机无引擎清单(qi21_i2i_workflow_fire 导入期要读)")
def test_bridge_template_reflatten_equality_1019():
    """1019 深查定谳入锁(用户令「必须深度查看与主工作流是否有区别…必须保持一致」):
    桥契约模板恒=画布的忠实机器投影——用重展平脚本现机制把画布内存再展(零落盘),
    须与盘上模板 graph 深度全等;t2i/i2i 双路均 force_upscale=False(1117 Gem ②
    接棒:503 节点级 mode4 旁路即旁路,与生成器 TARGETS 同笔)。
    1116 §五.4 三槽手术(i2i 路):盘上 i2i 模板=画布重展平+三参考链手术层——画布
    [11]/[17]/[12]/[18] 旁路态(mode 4)被 flatten 裁去,手术层按画布节点定义逐字
    移植补回+4015 绑 image_2/3(11/12 demo 值=画布现值;运行时由桥按张数剪链)。
    本锁红=画布动了模板没跟(1018-1019 mikkoani 漏挂同病根)或手术层与画布现值
    漂移(节点参数/连线拓扑任一变动),正路=重跑
    apps/build/scripts/qwen21_bridge_template_build.py --target <t2i|i2i>
    后重施三槽手术(手术源码=引擎侧 qwen21.py 注释指涉的本测试常量,双侧同源);
    引擎节点面(input 签名)变更时须重取快照:
    curl http://127.0.0.1:<manifest口>/object_info 取本锁涉类子集回写
    tests/fixtures/qi21_object_info_snapshot.json(82KB 瘦身件,全量 6.4MB 不入仓)。"""
    import sys as _sys
    _scripts = _TESTS_DIR.parents[3] / "apps" / "build" / "scripts"
    if str(_scripts) not in _sys.path:
        _sys.path.insert(0, str(_scripts))  # flatten 内部 from qi21_i2i_workflow_fire import PICKERS
    _spec = _ilu.spec_from_file_location(
        "qwen21_bridge_template_build_peer", _scripts / "qwen21_bridge_template_build.py")
    _mod = _ilu.module_from_spec(_spec)
    _spec.loader.exec_module(_mod)
    schemas = json.loads((_TESTS_DIR / "fixtures" / "qi21_object_info_snapshot.json")
                         .read_text(encoding="utf-8"))
    # 1116 三槽手术层常量(与盘上模板手术内容单源;画布 11/12/17/18 旁路态直投)
    i2i_three_slot_nodes = {
        "11": {"class_type": "LoadImage", "inputs": {"image": "clothing_light_blue_denim_shirt.png"}},
        "12": {"class_type": "LoadImage", "inputs": {"image": ""}},
        "17": {"class_type": "ImageScaleToTotalPixels", "inputs": {
            "upscale_method": "lanczos", "megapixels": 1, "resolution_steps": 32,
            "image": ["11", 0]}},
        "18": {"class_type": "ImageScaleToTotalPixels", "inputs": {
            "upscale_method": "lanczos", "megapixels": 1, "resolution_steps": 32,
            "image": ["12", 0]}},
    }
    for canvas_path, out_path, is_i2i in (
            (QI21, _IMG_DIR / "QwenImage2.1" / "1_文生图" / "qwen21-道劫-t2i-api.json", False),
            (_IMG_DIR / "QwenImage2.1" / "2_图生图" / "qi21-道劫-i2i.json",
             _IMG_DIR / "QwenImage2.1" / "2_图生图" / "qwen21-道劫-i2i-api.json", True)):
        # 1117 起两路均 force_upscale=False(生成器 TARGETS 同笔);三槽手术层=i2i 专属
        graph, _meta = _mod.build_graph(schemas, json.loads(canvas_path.read_text(encoding="utf-8")),
                                        force_upscale=False)
        if is_i2i:
            # i2i 路:重展平产物叠加三槽手术层后与盘上比(手术常量即上方单源)
            graph.update(json.loads(json.dumps(i2i_three_slot_nodes)))
            graph["4015"]["inputs"]["images.image_2"] = ["17", 0]
            graph["4015"]["inputs"]["images.image_3"] = ["18", 0]
        disk = json.loads(out_path.read_text(encoding="utf-8"))["graph"]
        assert graph == disk, (
            f"{out_path.name} 与画布内存重展平不一致——画布改动后须重跑 "
            f"qwen21_bridge_template_build.py --target "
            f"{'i2i' if is_i2i else 't2i'}(i2i 须再施三槽手术)后提交(模板是生成物永不手改);"
            f"首个差异节点: "
            f"{next((k for k in sorted(set(graph) | set(disk)) if graph.get(k) != disk.get(k)), '?')}")
