# AICG3D-CSR 试跑记录（2026-12-08）

## 目的

验证 AICG3D 的 CSR（视频内换人/换景）值不值得纳入 H3 产线，重点看三件事：身份是否换得掉、动作/运镜是否守住、耗时能不能接受。

## 安装

| 位置 | 内容 | 状态 |
|---|---|---|
| Mac 引擎 `custom_nodes/comfyui-AICG3D-CSR` | 插件本体（commit `fc3ea16`） | 5 节点注册成功；Mac 无 H3 权重，只验证到加载 |
| Win 引擎 `E:\IP\漫影工作室\comfyui\ComfyUI\custom_nodes\comfyui-AICG3D-CSR` | 同一份（18 文件，与上游 `fc3ea16` 逐件 SHA256 一致；2026-12-09 原地补 `.git`，收编为 git 浅检出 `main@fc3ea16`，远端指向 GitHub） | 5 节点注册成功；同步器比对命令实测 `HEAD == origin/HEAD`，设置里再同步会报「已是最新」；收编时插件文件逐字节未变、引擎未重启 |
| Win 引擎 `models/loras/h3_character_swap_v1.5.safetensors` | 角色替换 LoRA，155,110,792 B，sha256 `8f2c3c3e…5218f`（与作者仓库 SHA256SUMS 一致） | 本机已安装；不随插件同步清单提供 |

LoRA 来源：HuggingFace `akatz-ai/MiniMax-H3-Character-Swap-LoRA`，作者将 v1.5 标为新换人推荐版本，README 建议强度 1.0；权重随附 MiniMax H3 Community License Agreement。**本记录不作法律适用性判定**；部署地区、适用范围及再分发须以随附 LICENSE 全文和法律意见为准，勿据仓库页面摘要推断“某地区可用”。该权重不随本仓库分发。

插件代码许可：`comfyui-AICG3D-CSR` 为 MIT（仓库 LICENSE，2026-12-09 核对 LICENSE 全文与 GitHub 仓库信息）；同作者的另一仓 `comfyui-AICG3D` 是 GPL-3.0，两者不要混为一谈。插件自带的 `LEGAL.md` 写明使用边界：这是深度合成 / 人脸替换类工具，被替换的人物与参考图人物须为本人或已取得明确授权，公开传播的合成内容应作显著标识，不得用于伪造身份等用途；底模与 LoRA 的授权由使用者自行确认。

## 测试素材

- 源片：`MA/workflow-images/chapter-001/videos-4k/s19-h3-4k.mp4`（3840×2220 / 24fps / 15.1s / 362 帧，白发男子窗边坐）
- 角色图：`MA/store/assets/files/role/丁兰/丁兰_f3230486.png`（全身），另裁半身肖像 `csr_char_dinglan_portrait.png`
- 场景图：`MA/exports/chapter-001/derived-assets/var-chapter-001-dugu-grey-town.jpg`
- 试跑时 Win `ComfyUI/input` 使用 ASCII 别名 `csr_*`；已于 2026-12-09 清出独立副本。Win 生成的 3 条视频与 4 份测试素材以哈希校验 ZIP 保留于 `E:\IP\dhp\comfyui\output\AICG3D-CSR\CSR-test-evidence-20261208.zip`，没有把 Win 生产视频只留在 Mac。

## 结果

| 轮次 | 时长/帧 | 参考图 | 提示词 | 采样 | 结果 | 耗时 |
|---|---|---|---|---|---|---|
| 1 | 15s / 360 帧 | 丁兰全身图 | 自定义六段式 | 8 步 euler/beta | 出片成功；人物仍是原白发男子，场景/动作/音轨守住 | 18 分 04 秒 |
| 2 | 5.2s / 125 帧 | 丁兰半身肖像 | 插件自动模板 | 16 步 er_sde/beta | 服装、发型跟随参考；**脸仍是原男子**；场景/动作守住 | 6 分 45 秒 |
| 3 | 5.2s / 125 帧 | 丁兰半身肖像 | 插件自动模板 | 8 步 er_sde/normal + 角色替换 LoRA 1.0 + Pika turbo 8step 1.0 | **换脸成立**：面部年龄/五官跟随丁兰（老年、窄眼、瘦削），服装深色破袍、场景/动作/机位守住；段内发型从盘发漂成散发 | 4 分 08 秒 |

第 2 轮已排除“提示词写法、参考图绑定”两类原因：参考绑定预览确认 `Picture 1` 正确指向丁兰；换成肖像和自动模板后脸仍不换，说明缺的是身份适配权重，而不是提示。

第 3 轮对照图（上排源片、下排输出）：`../evidence-aicg3d-csr-1208/run3-swap-compare.jpg`；脸部对照：`../evidence-aicg3d-csr-1208/run3-face-vs-ref.jpg`、`../evidence-aicg3d-csr-1208/run3-face-4s.png`。第 1、2 轮对照：`../evidence-aicg3d-csr-1208/run1-15s-compare.jpg`、`../evidence-aicg3d-csr-1208/run2-5s-compare.jpg`。

## 结论

- CSR 节点链、素材载入、分段、音轨保留、输出封装都能正常跑；动作/运镜/场景基本按源片保留。
- 不做身份适配时，ref2va 只带走服装、发型、画风，脸留在源片人物；挂上角色替换 LoRA（v1.5，强度 1.0）后脸会跟随参考人物，属于“近似替换”，不是像素级换头。
- 已见缺陷：段内发型会漂（盘发→散发）、身份相似度受参考图角度限制；单段 5 秒内的稳定度可用，再长要分段接续才能判断。
- 成本：5.2 秒 / 736×416 / 8 步约 4 分 08 秒（约 48 倍实时），15 秒 / 8 步约 18 分；4K 需另接超分。24G 单卡只适合少量镜头返修，不适合整章量产。
- 与现役 Viggle 视频重制相比，CSR 的优势是 H3 原生、可同时换人与换景、保留源音轨、API 可直接接我们侧；劣势是耗时与身份稳定度。

## 工作流落位

按用户 1208 指令放入生产真源的测试夹，并同步清单锚点。共四件、两对（画布件 + 同干名 `-api` 件）：

- `apps/backend/comfyui/workflows/2_视频/H3视频/7_测试/`
  - `社区-CSR-人物场景替换-单链四节点.json`（插件原厂 UI 工作流，原样）
  - `社区-CSR-人物场景替换-单链四节点-api.json`（插件原厂 API 工作流，与上件成对）
  - `换人-单链四节点-1208.json`（本次实测配置的画布件：Cobijada + Pika ref2va + h3_character_swap_v1.5，5.2 秒 / 736×416 / 8 步）
  - `换人-单链四节点-1208-api.json`（第 3 轮实际投单的 API 图，原样；与上件成对）
- 清单：`docs/comfyui-kb/漫影工作流清单.md` 锚点 181→185，并追加 1208/1209 入账注记。
- 参考区保留原包 7 件（10/11/12/13/18/20/22 号）在 `docs/comfyui-kb/参考_提示词工程/AICG3D-20261207/workflows/`。
- 引擎用户区（`ComfyUI/user/default/workflows/`）按规范**会话零写入**；插件自带工作流在 `custom_nodes/comfyui-AICG3D-CSR/workflows/` 内，画布侧栏可直接打开。
- 落位审计：`python3 apps/build/scripts/workflow_placement_audit.py` → 10/10 通过（真源计数 185 == 清单锚点 185；`-api` 成对检查通过）。

### 1209 更正：实测配置改为「画布件 + `-api` 件」成对

1208 首次落位时，实测配置只存了一份 API 图（顶层 `{"1":…}` 的平铺格式，占着不带后缀的干名）。侧栏过滤只认两种形态：文件名以 `-api.json` 结尾的，以及带 `schemaVersion` + `graph` 的桥模板。平铺 API 图两种都不命中，结果是它会出现在侧栏里、但画布打不开（后端代码注释里说的「变相误置件」）。因此改为成对存放：画布件进侧栏可直开，`-api` 件按规则不进侧栏、留给直投。

画布件由真实 ComfyUI 前端生成（Win 引擎 0.46.3；发车与写类请求硬拦，引擎零写入），工具 `apps/build/scripts/csr_canvas_probe_1209.mjs`：

1. 加载原厂界面图，按控件名把实测投单图里的值逐个填进去，导出执行图，与实测投单图对拍——4 个节点、3 条连线、全部参数一致，无缺失、无多出、没有对不上控件的键。
2. 把生成的画布件写到盘上，换一个干净页面重新加载，再导出执行图对拍——同样全等，4 节点在位、无缺失节点定义。
3. 落位文件与被验证的那份 SHA256 相同（`98a8ea6e…0eef65`）；实测投单图改名后内容逐字节未变（`d7f3c78d…7edcc`）。
4. 用后端侧栏清单函数实测：两个画布件进侧栏，两个 `-api` 件被滤出。
5. 这道门见过变红：把期望图改坏两处标量、一处连线后复验，退出码 1 并逐项点出差异；重新生成一遍，与已入库画布件除随机工作流 id 外完全一致。

画布件在真实前端里打开的样子（四节点、插件角标、连线）：`../evidence-aicg3d-csr-1208/canvas-open-1209.png`。节点 ③ 的 `time_slots` 文本框会压在模式下拉框上，这是上游插件界面自身的排版，原厂件同样如此，不影响取值。

复跑须先取回输入。画布件和 `-api` 件引用的两份素材 `csr_s19_src.mp4`、`csr_char_dinglan_portrait.png` 是试跑时的 ASCII 别名副本，已清出引擎 `input`，现存于 `E:\IP\dhp\comfyui\output\AICG3D-CSR\CSR-test-evidence-20261208.zip`（连同另外两份素材和 3 条输出，共 7 件）。复跑前解压回 `ComfyUI/input`，或把两处改指自己的素材。

## Win 测试产物归档与清理

- 本次 4 个 Win 输入素材副本、3 条 CSR 输出视频已在 Windows 端写入 ZIP、解压校验 SHA256 后再删除原副本；归档当前位于 `E:\IP\dhp\comfyui\output\AICG3D-CSR\CSR-test-evidence-20261208.zip`（52,745,908 B）。
- Mac 项目中的源片/角色图/场景图未动；仓库里的对照图证据保留在 `docs/comfyui-kb/evidence-aicg3d-csr-1208/`。
- 清理了本轮创建的 `E:/IP/tmp` 测试 zip、启动脚本和 probe 脚本；未扫删该目录其他文件。
- 回退见下节（插件目录和 LoRA 保留，未卸载）。

## 回退

- CSR 插件目录保留在 Mac 和 Win 两台引擎中，登记于插件同步清单与策展清单。Win 那份 1208 是手工拷入的（没有 `.git`；同步器对这种目录只会报「非 git 仓，保留不动」，永远不会更新），2026-12-09 已原地补 `.git` 收编为 git 浅检出：上游没有前进，仍在 `fc3ea16`；插件文件 18 件 SHA256 前后一致，引擎未重启；Win 引擎 venv 里 CSR 的依赖本来就齐全，没有安装任何包。撤销收编 = 删掉该目录下的 `.git`。
- 仍未做：在设置 UI 上实际点一遍 CSR 的同步、更新、卸载流程。本次只验证了同步器的比对命令（`HEAD == origin/HEAD`）和 5 个节点仍在册；上游发布新版后的更新与依赖安装状态未验证。
- 角色替换 LoRA 仍在 Win `models/loras/h3_character_swap_v1.5.safetensors`；它不随仓库或插件同步清单分发，卸载/移除需单独操作并更新 Win 库存。
- 如决定撤出插件：先经插件管理 UI 扫工作流引用、卸载或协调两台引擎，然后再清模型/库存；本记录不建议手工直接删目录。

## 附：引擎重启与队列

- Win 引擎使用本机 EngineDurable 计划任务链启动（启动时间 2026-12-08 11:45:37；未发现本轮临时 `MYStudioEngineCSR` 任务），并非本轮创建长期独立计划任务；设置 UI 切换/启动管理归属待从桌面端确认。
- 试跑期间另一会话的 `TextGenerateV2` 任务出现 28% / 4668 token 停滞并伴随引擎 HTTP 阻塞/显存 OOM；完成本轮后再次复现一条其他 video 任务在引擎队列。相关任务未由本试跑取消或改写。
- 本次清理仅删 CSR 试跑输入/输出副本，不删仍在跑任务可能引用的素材。
