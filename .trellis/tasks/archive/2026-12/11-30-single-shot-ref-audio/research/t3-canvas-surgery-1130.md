# T3 画布件手术记录(第 1 轮,2026-11-30)

被测件:`apps/backend/comfyui/workflows/2_视频/H3视频/1_漫影自研/单镜.json`(93→96 节点,154→162 连线,last_link_id 886→894)。本工未触碰工作树其他在途件;未 commit。

## ① 物理预置三节点(全 mode=4 旁路出厂)

| id | type | pos | size | title | 接线 |
|---|---|---|---|---|---|
| 1005 | LoadAudio | (600,1220) 输入组 | [330,110] | 参考音频(出厂旁路·手动选) | out AUDIO→links[890,894];widgets_values=["",""] |
| 1063 | MiniMaxH3NativeAudioLock | (2100,560) 加载模型组 | [330,160] | 段A·参考音轨锁(出厂旁路) | model←774(1071)、av_latent←767(2012)、audio_vae←889(1004)、audio←890(1005);model→887(2031.model)、av_latent→888(2032.latent_image) |
| 3045 | MiniMaxH3NativeAudioLock | (2100,800) 加载模型组 | [330,160] | 二采·参考音轨锁(出厂旁路) | model←608(3044)、av_latent←604(3003)、audio_vae←893(1004)、audio←894(1005);model→891(3042.model)、av_latent→892(3043.latent_image) |

新连线 887-894 八条;四条既有线只改 target 端(774→1063、767→1063、608→3045、604→3045),origin 端未动;1004.VAE 扇出追加 889/893。字段形态按本画布 5014 家法(inputs 无 widget 键、exact_audio 输出无 links 键、widgets_values=[]、带 title)。

## ② 验证读数(本工实跑)

- **连线闭合**:96 节点/162 link 全端点存在,零悬空,零一槽双线;12 处新端点逐条断言全中(1063:1071/2012/1004/1005,3045:3044/3003/1004/1005,2031.model←1063、2032.latent_image←1063、3042.model←3045、3043.latent_image←3045);5014 四入线原样 [843,859,854,840]。
- **est 三零**(口径=技能 `tools/workflow_layout.py:66-83` est_size:高 36+rows×24+控件×30+28,预览类+260——LoadAudio/AudioLock 均非预览类,workflow_layout.py:52-56 清单实核;宽 max(250,size[0])):
  - 1005 est 盒 (600,1220)-(930,1368);1063 (2100,560)-(2430,720);3045 (2100,800)-(2430,960)。
  - 节点重叠(涉新节点)=0;**全画布 est 盒重叠对(改后)=0**;组间重叠=0;负区=0;三新节点 est 盒全含于组框(输入组 101 / 加载模型组 100)。
  - 间距:同列纵距≥80 / 同行横距≥200 全过(1063↔1033 横距 220、1063↔3045 纵距 80、1005↔41 纵距 82、1005↔51 纵距 108)。
- **bypass 直通(⑤,结构核,未起引擎)**:AudioLock inputs model(MODEL)/av_latent(LATENT)/audio_vae(VAE)/audio(AUDIO) → outputs model(MODEL)/av_latent(LATENT)/exact_audio(AUDIO)(本画布 5014 实形态);mode=4 逐口同型透传,四条消费线(2031.model/2032.latent_image/3042.model/3043.latent_image)拿到的前值信号=1071/2012/3044/3003 原信号,出厂态信号流=改前同型。
- **diff 最小**:git diff 删除行 12 行全部=预期集合(last_link_id、4 条入线 link id、4 条 link 数组目标端、1004 扇出尾行重排);JSON round-trip 格式核过(indent=2、无尾换行,改前改后格式同源)。

## ③ 门禁读数(命令原样)

- **sync** `cd apps && python3 -m pytest backend/comfyui/tests/test_workflow_template_sync.py -q`:
  - 改前基线:`2 passed, 7 subtests passed in 0.10s`(本工实跑)。
  - 改后:`2 failed, 1 passed, 6 subtests passed`,红项三条——
    1. `[三采-单镜·类谱] LoadAudio: 源=1 模板=0(差异未在白名单)`
    2. `[三采-单镜·类谱] MiniMaxH3NativeAudioLock: 源=3 模板=1(差异未在白名单)`
    3. `test_union_fixture_covers_all_sources: fixture 缺类 LoadAudio`
- **t3wf** `cd apps && npm run test:workflow`:
  - 改前基线与改后红项**逐字一致**(本工两次实跑):qi21-道劫-t2i crossings 61>52+occlusion 13>12、qi21-道劫-i2i crossings 99>93(qi21 棘轮=他会话在途件,非本役);段2 contract 275 passed 1 skipped;段4 placement 10/10。
  - 注:本役四条重布线不在 t3wf 捕获面(workflow_gate.py:92-96 契约清单不含 test_three_stage_contract.py,其 :342/:344/:232 钉的是改前直连;布局棘轮只罩 qi21 三件 workflow_gate.py:100-104)。契约测试扩展(AC8「随新接线扩展」)属后续轮任务,本工文件许可清单不含测试件,未动。

## ④ sync 门转绿路径(超出本工文件许可,如实上报)

门红线读的是 `h3-three-stage-template.api.json`(test_workflow_template_sync.py:138-145 单镜对 `api` 字段),不是 GUI 档 `h3-three-stage-template.json`——该件不在本门任何 pair。故:
- 转 green 需二选一:(a) `.api.json` 类谱同步(与 design.md:13「API 模板母本零改动」冲突,且不在本工允许清单);(b) 测试白名单扩 LoadAudio/AudioLock 旁路面 + fixture 补 LoadAudio 类(测试件/fixture 不在允许清单)。
- 本工因此**未动 GUI 档**:该件(67 节点)连既有 5014 AudioLock 都不在,是 App 发车缩减适配形态;向其注入画布旁路节点无任何门要求,且不解决门红——按「改动最小化」不动,留裁决。
- 三处接线对照(AC5)其余两处(API 模板/组装器)归 T2 轮;本记录提供画布侧锚点全表(见 ①)。

## ⑤ 未跑项(如实)

- implement.md T3.3 的 multiseg_ui_canvas_probe.mjs 真实前端加载对拍:不在本轮门禁清单(sync+t3wf),未跑。
- 引擎侧 bypass 行为实跑:禁起停 Win 引擎,仅结构核(见 ②)。

---

# 第 2 轮补充(2026-11-30,同步门红触发 GUI 档同型条件)

## ⑥ GUI 档同型手术(实施)

被测件:`apps/frontend/lib/comfyui/h3/templates/h3-three-stage-template.json`(67→70 节点,103→111 连线,last_link_id 795→894)。与画布件同一手术形:id 族同源(四锚线 774/767/608/604 与新 id 887-894 在该件同样空闲),八新线/四线穿锁/1004 扇出追加 889+893 逐字同型;1005 落输入组(3382,2546) size[330,110](多 `widgets_values_named:{"audio":""}` 从该件家法)、1063 (1530,500)/3045 (1530,740) 落加载模型组 size[250,160](该件空位列窄)。diff 239+/12-,删除行 12 行=预期集合(与画布件逐行同构)。

**该件消费方(改前实查)**:组装器薄壳/画布直开路真源——h3-shot-video-workflow.ts:18 import、:693「母体=h3-three-stage-template.json=repo 主线件」、comfy-canvas-open-workflow.ts:201「原样拷贝语义」;T2 在途测试仅薄面引用(test:1041 `{id,type,mode}`,无节点数钉,grep 实证)。mode=4 出厂→原样拷贝/直开路行为零变;R2「手动直跑路可见可调」由此件落地。

**GUI 档基线残留(如实,均非本役引入、本役零新增)**:①est 盒重叠对基线=45、改后=45(新节点涉 0);②组框互叠 1 对(组100×组101 bounding 交叠)HEAD=1、改后=1(组框未动);③link type/端点异常 12 条(502/574-578/601/758 in,602/766/767/795 out——ComfySwitchNode COMFY_MATCHTYPE_V3 出口与 LATENT 连线类型标记的既有特性)HEAD 集合=改后集合逐一同集,新线 887-894 零异常。新节点负区 0、间距全过、est 全含组框(核验脚本实跑读数)。

## ⑦ 第 2 轮门禁读数(命令原样,本工实跑)

- sync `cd apps && python3 -m pytest backend/comfyui/tests/test_workflow_template_sync.py -q`:`2 failed, 1 passed, 6 subtests passed`(与本轮开工时 orchestrator 反馈同红集:类谱 LoadAudio 源=1模板=0、类谱 MiniMaxH3NativeAudioLock 源=3模板=1、fixture 缺 LoadAudio)。**GUI 档编辑不改变此门**——门读 `.api.json`(test_workflow_template_sync.py:138-145),GUI 档不在任何 pair,预判与实测一致。
- t3wf `cd apps && npm run test:workflow`:段2 275 passed 1 skipped;段3 红项与改前基线逐字一致(t2i crossings 61>52+occlusion 13>12、i2i crossings 99>93=qi21 棘轮他会话在途件);段4 10/10;汇总 RED 仅 layout。

## ⑧ sync 门转绿路径(仍超出本工文件许可,直陈)

门红三条的转 green 只落在两处,均不在本工允许清单:
- **(a) 测试件扩面(推荐路径)**:test_workflow_template_sync.py `PAIRS[0].class_allowed` 增 `LoadAudio`/`MiniMaxH3NativeAudioLock` 注释「画布旁路出厂三节点,API 面由组装器动态注入(T2/design.md:12-13)」+ fixture `template_sync_object_info_1123.json` 补 LoadAudio 类条目——语义=白名单口径沿 MyShot 先例扩旁路面,门自身不变松。
- (b) `.api.json` 物理预置同型:与 design.md:13「API 模板母本零改动」正冲突(母本若预置,T2 动态注入会双锁),不取。
裁决与实施归 T6 收口轮或脚本主;本工第 2 轮已做完许可清单内全部事项(画布件+GUI 档+research)。

---

# 第 3 轮存照(2026-11-30)

- 状态复核(实查):画布件 96 节点/162 线/last_link 894、三新节点 mode=4 原样;GUI 档 70/111/894、三新节点 mode=4 原样;白名单仍 `{"MyShot"}`(test_workflow_template_sync.py:142)、fixture 仍缺 LoadAudio——无他会话处置痕迹,反馈非陈旧。
- 门禁复跑(命令原样,本工实跑):sync `python3 -m pytest backend/comfyui/tests/test_workflow_template_sync.py -q` = `2 failed, 1 passed, 6 subtests passed`,红三条与第 2 轮/orchestrator 反馈逐字一致;t3wf `npm run test:workflow` = 段2 275 passed、段3 红 qi21 棘轮逐字同基线(t2i 61>52+occlusion 13>12、i2i 99>93)、段4 10/10——合其「红项=改前基线」门标准。
- **结论:本工许可清单(单镜.json / GUI 档同型 / research/)内事项第 3 轮起为零**;sync 残红的两个可行处置面(测试件白名单+fixture 扩面,或 .api.json 类谱政策变更)均不在许可内。同件同红循环重派无增量,按纪律停手上报,待裁决。

---

# 第 3 轮处置(2026-11-30,宿主裁定后实施)

## ⑨ 宿主裁定(escalate 应答,原文要旨)

采纳推荐路径(a):白名单加法式扩类,**test_workflow_template_sync.py 临时入本工许可清单,仅限加法式登记,禁削弱/删除断言**;fixture 同文件系一并加法扩类附注;`.api.json` 恒零改动;GUI 档该门不读、不再动。

## ⑩ 实施(本工实改,均加法)

1. `apps/backend/comfyui/tests/test_workflow_template_sync.py:141-146`:三采对 `class_allowed` 扩为 `{"MyShot","LoadAudio","MiniMaxH3NativeAudioLock"}`,`class_why` 补注「音频参考注入组装期动态面,画布旁路承载,.api 零改动(design.md 裁定)」;断言本体(diff_report/edges/censuses)一字未动。
2. `apps/backend/comfyui/tests/fixtures/template_sync_object_info_1123.json`:尾部追加 `LoadAudio` 条目(52 类),形态照 LoadImage 家法(input/input_order/output/output_name/python_module「comfy_extras.nodes_audio」/category「audio」/search_aliases 三条/essentials_category「Audio」);audio combo 冻结为**空选单**`[[]]`——本机托管引擎家 input 目录实查零音频文件(nodes_audio.py:403 按内容类型过滤,ls 实证 60 项全图像/目录),不造假名单;文本级插入既有字节零动(diff 38+/1-,唯一 -1=尾行 `}`→`},`)。fixture 消费方实查仅此测试自身(grep 全仓)。
3. LoadAudio INPUT_TYPES 一手源:本机托管引擎家 `comfy_extras/nodes_audio.py:398-414` 只读实读(audio Combo+upload=audio、输出 AUDIO)——只读不写,引擎家零改动。

## ⑪ 第 3 轮门禁读数(命令原样,本工实跑)

- **sync 转绿**:`cd apps && python3 -m pytest backend/comfyui/tests/test_workflow_template_sync.py -q` = `2 passed, 7 subtests passed in 0.11s`(与役前基线同绿)。
- t3wf:`cd apps && npm run test:workflow` = 段2 PASSED、段3 红=qi21 棘轮逐字同基线(t2i crossings 61>52+occlusion 13>12、i2i crossings 99>93)、段4 10/10——合「红项=改前基线」门标准。
- 本轮未动:单镜.json、GUI 档、.api.json(零触碰,git diff 实证仅测试+fixture 两件新增改动)。

---

# 独立评审轮 2 处置(2026-12-01)

## ⑫ 评审发现与两案枚举(实跑证据)

- 评审指出:契约扩展钉面(双锁八入线/四连线/mode=4)后,唯一剩红=test_no_negative_zone_and_no_leftward(test_three_stage_contract.py:313,link 604 [3003]→[3045] 左向)。
- **A 案(双锁右移)全枚举**:左向窗口 1063.x∈(3550,3590)、3045.x∈(5023,5673);两区行距节拍恒 80px、无 160px 净档——最小级联(2021/2022/2032/3031 下移 240+组框加高)实测落位后 spacing_far 67→**69**(新对 (1063,3031,1053)/(3045,3061,443),layout_check 实跑;契约 22/22 转绿但顶 far 棘轮);而 `--write-far-baseline` **只增新件或调低,调高抛 ValueError**(workflow_layout_normalize_campaign.py:20/:333-334)——救济路径结构性走不通。
- **B 案(宿主裁定)**:回退双锁至输入/加载组空位+宪法冻结豁免钉死 6 条左向线。理由:①宪法三防线门正当用途正是此类跨组旁路接线;②A 动 far 基线=棘轮膨胀开口;③est/间距/far 全洁更利画布可用性。

## ⑬ B 案实施(2026-12-01,本工实改)

1. **回退**(仅 pos,拓扑零变):画布 1063→(2100,560)、3045→(2100,800),2021/2022/2032/3031 y 回原值,组框高回 2832/2484;GUI 档 1063→(1530,500)、3045→(1530,740)。
2. **est_spacing 修复**(回退后 layout_check 实跑暴露 2 对:(1032,1063)/(1032,3045) 行距 70<200——根因=第 1 轮本工间距检查器真值性 bug(xov 负值时 `not xov` 误判)漏报,自第 1 轮即存在,非本轮引入):1033 BlockSparseAttention 右移 180→(2830,556)(仅 pos,连线零变),双锁右移 140→(2240,560)/(2240,800)。修后 layout_check 实跑:est_overlap 0/**est_spacing 0**/negative 0/group_overlap 0/node_out_of_group 0/edge_tight 0/**spacing_far 67(=基线)**/**leftward 6(恰冻结集)**;crossings 1329/occlusion 90(本件无棘轮钉,仅记录)。
3. **宪法冻结豁免落测试**(宿主批准,test_three_stage_contract.py 仅此一体):test_no_negative_zone_and_no_leftward 增 `AUDIO_BYPASS_LEFTWARD` 六线端点双锁(link id→源.槽→目标.槽)+数量锁(全图左向线恰=豁免集,多一条即红),理由注释入 docstring。六条清单(AC5 接线对照·画布侧):
   | link | 端点 | 左向原因 |
   |---|---|---|
   | 774 | [1071].MODEL→[1063].model | 段A 锁落加载组,预览器在一采样列 |
   | 767 | [2012].0→[1063].av_latent | 臂选择出口在采样列,锁在加载组 |
   | 608 | [3044].MODEL→[3045].model | 二采链尾在二采列,锁在加载组 |
   | 604 | [3003].latent→[3045].av_latent | 二采合并在二采列,锁在加载组 |
   | 889 | [1004].VAE→[1063].audio_vae | 音频 VAE(2570)在加载组右列,锁位其左 |
   | 893 | [1004].VAE→[3045].audio_vae | 同上 |
4. far 基线件 fixtures/workflow_layout_far_baseline.json **禁碰未碰**(67 原样)。

## ⑭ 评审轮 2 门禁读数(命令原样,本工实跑)

- `python3 -m pytest backend/comfyui/tests/test_three_stage_contract.py -q` = **22 passed**(冻结豁免版)。
- `python3 -m pytest backend/comfyui/tests/test_workflow_template_sync.py -q` = 2 passed, 7 subtests(仍绿)。
- `npm run test:workflow` = 段2 **PASSED**(五契约 275 passed 1 skipped,含第五件布局门——上轮 spacing_far 1 failed 已消除)、段3 FAILED=qi21 棘轮逐字同基线(t2i crossings 61>52+occlusion 13>12、i2i crossings 99>93)、段4 PASSED 10/10。
- GUI 档本轮回退后无门读取(该门不读 GUI),est 状态随其机排基线(45 对量级,如实)。
