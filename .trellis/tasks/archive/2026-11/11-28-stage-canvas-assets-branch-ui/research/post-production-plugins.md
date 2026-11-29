# 后期制作:本地插件全量盘点与「用现成工作台」的结论(2026-11-28)

> 用户原话(本轮,2026-11-28,按先后):
> - 「后期制作迁入 ComfyUI,也不一定,主要是现在我感觉有插件可以解决这个问题啊,比如 Remotion,或者另外一个插件,你认真查查这个方面的逻辑」
> - 「不是联网,是本地安装的插件里面,这个项目安装的某些插件里面是否有那种剪映后期界面什么的工作台」
> - 「你知道 remotion 有个本地网页启动知道吗?启动后可以向上面摆放音频,视频等等内容,这个知道吗?」
> - 「除了 Remotion Studio 这个我记得还有一个其他插件有这个功能,你知道吗?」
> - 「FreeVideo 与这个没有关系,不用管它」
> - 「HyperFrames 只是 Remotion 的附加插件,不用管 HyperFrames」
> - 「Remotion Studio 就是后期制作工作台对吧?」
> - 「没有其他插件有这个功能对吗? /Users/zhengbingjin/Project/Github/MYStudio/apps/node_modules/ 这个下面你所有的都查了?这个方面功能的?」
> - 「对,就是 https://github.com/Vincentwei1021/video-shotcraft 这个插件,现在这个里面有3个逻辑,一个是remotion的这个studio,一个是comfyui的视频工作台(自制),一个是 video-shotcraft 这个插件,重复且混乱,目前为了保证2套集成,就是 remotion + comfyui,我现在觉得,将 video-shotcraft 这个插件 全部转成comfyui的代码,然后外部去除 video-shotcraft 这个插件,保证2套干净,也能在 comfyui中用视频工作台,后期制作,这个设计是否可以?」
> - 「如果在comfyui里面做了这个后期制作视频工作台,就不用 渲染怎么回到 Remotion了,并且在打开这个界面时,不用卸载,覆盖,重新加载comfyui等等一系列的操作」
> - 「1: 以并入的工作台为主,Remotion Studio 不作必经步骤,2 宣传片知识库(约 53 MB)不并入;3,按照你的建议, 都落实到trellis任务文档中吧」
> - 「comfyui中默认不走这个 Remotion studio 了后期制作,要走这个comfyui自己的video-shotcraft ,能理解吗?但是要有按钮,如果真想走 Remotion studio 也可以」

做法:以**本地实证**为主——读本机已装包的源码与界面组件、项目自己的承载与投影代码、各处已装插件。联网只用于核对两个外部技能的上游身份,结论一律以本地为准。路径与行号为本日盘上实物。

> **同日第五轮更正**:用户已定向「并入 ShotCraft 工作台、退役外部插件」,§1 第 3 点与 §6 的「先验证再二选一」作废,以 §9 为准;§6 第 1、4 点与 §7 的待核实项仍有效。

## 1. 结论

1. **本地确有两个现成的「后期制作工作台」**,都能「在本地网页的时间线上摆放、增删、拖动裁剪音视频」,不必自己再画:
   - **Remotion Studio**(4.0.534)——**已经接进** MYStudio,现在的工作台页面就是用 iframe 装着它;
   - **Video ShotCraft 的「动效工作台」**(ShotCraft Workbench)——本项目登记的第五个视频工作流插件 `video-shotcraft` 里自带的**剪映式浏览器后期台**,10 月 10 日装入 App 数据目录,**从未接入**:MYStudio 只从它那儿移植了镜头配方。
2. 用户的几句判断核对如下:「Remotion 有本地网页、可往上面摆音视频」——**属实**;「除 Remotion Studio 外还有一个插件有这功能」——**属实,就是 ShotCraft 动效工作台**;「Remotion Studio 就是后期制作工作台」——**对**。
3. 所以方向改为:**不把后期制作重画进 ComfyUI,直接用现成工作台**;ComfyUI 里的节点只负责把本章素材备好、一键打开工作台。
4. 用户排除的两件不纳入:FreeVideo、HyperFrames。事实更正一句备查:HyperFrames 是 HeyGen 的独立框架(本机 0.8.143 自带 Studio 网页与时间线),不是 Remotion 的附属插件;在本项目里只当叠加层旁路用。

## 2. 查了哪些地方(全量范围)

| 位置 | 规模 | 做法 | 结果 |
|---|---|---|---|
| `apps/node_modules`(含 pnpm 依赖仓) | 1109 个仓目录,去重 1029 个包 | 逐包读名称、自述、关键词、可执行命令,按视频/音频/时间线/编辑器等 40 余个词筛 | 命中 111 个;与视频时间线编辑有关的只有 Remotion 自家 24 个包,其余是代码/Markdown 编辑器、3D、媒体编码库、乐谱、动画函数 |
| ComfyUI 引擎家 `custom_nodes` | 57 个节点包 | 看是否挂自己的前端(`WEB_DIRECTORY`),再在自述与前端代码里数剪辑/时间线/轨道词 | 有剪辑界面的:FreeVideo、LTX Director(绑 LTX 生成);只有生成用分段时间轴的:`ComfyUI_MiniMaxH3_Director`、`ComfyUI-MiniMaxH3-Easy`;其余命中为关键词误中 |
| App 的渲染插件 `electron/rendering/plugins` | 11 个 | 逐个读头注 | 有编辑界面的只有 `remotion` |
| 登记的视频工作流插件 | 5 个:`remotion`、`video-use`、`hyperframes`、`video-shotcraft`、`seedance-prompt`(`video-workflow-schema.ts:293`) | 逐个找到本机安装处 | **`video-shotcraft` 的能力库里有动效工作台**(见 §4) |
| App 数据目录各 profile | `hyperframes-profile`、`video-shotcraft-profile`、`remotion-runtime`、`remotion-studio` 等 | 开箱 | ShotCraft 工作台源码在 `video-shotcraft-profile/content/workbench/` |
| 技能目录(项目、`~/.agents`、`~/.zcode`) | 全部 | 按自述筛 | 除 Remotion 官方技能外无剪辑类 |
| 受管 Python 环境(3 个) | pip 全表 | 按音视频处理库筛 | 只有处理库(av、opencv、scenedetect、pydub、whisper 等),无剪辑界面 |
| 仓库根 `Library/` | 只有 `ai` | 开箱 | 无 |

## 3. 现行后期链路与 Remotion Studio 的实证

**现行链路**(读自源码):

| 环节 | 事实 | 出处 |
|---|---|---|
| 章流水线不管视频 | 只有资产生成→衍生闭环→分镜绑定三步 | `chapter-pipeline.ts:54-81` |
| 「一键生成所有视频」 | 配音与音色分配→AI 选每镜运镜→建 Remotion 单镜任务入队→跑 video-use→提示「请在视频工作台确认」 | `useChapterAutoVideoActions.ts:65`、`:276-363`、`:525-533` |
| 工作台什么时候让开 Studio | 本章工程已在 + 每镜 Remotion 渲染成功 + video-use 已确认 + HyperFrames 已完成 | `WorkbenchTab.tsx:137-143`、`:1437` |
| Studio 怎么装进来 | `<iframe src={会话地址}>`,地址恒为 `http://127.0.0.1:<端口>/…` | `NativeRemotionStudioHost.tsx:46`;`remotion-studio-ipc.ts:206` |
| Studio 服务怎么起 | 主进程用 `@remotion/studio-server` 在环回口起服务,钉版 `4.0.534`,前面加带令牌的鉴权代理 | `remotion-studio-internals.ts:6`、`:73`;`remotion-studio-service.ts:10-15`、`:110` |
| Studio 里能不能渲染 | 能:Studio 的渲染队列回调已接到 App 的持久队列 | `remotion-studio-start-options.ts:55-60` |
| 传给 Studio 的投影 | 程序生成的 TSX:每镜 `Sequence`+`Video`+字幕 `Interactive.Div`;白名单只有 `AbsoluteFill/Composition/Interactive.Div/Sequence/Video`——**没有 `Audio`,没有数组** | `chapter-studio-projection.ts:68-88` |

**Remotion Studio 4.0.534 能力**(证据在 `apps/node_modules/@remotion/studio/dist/components/` 与 `.agents/skills/remotion-interactivity/SKILL.md`):

| 能力 | 本机证据 |
|---|---|
| 本地网页 | `npx remotion studio`;本项目由 studio-server 起在 `127.0.0.1` |
| 画布上点选、拖动、缩放、旋转、改样式、改关键帧 | `SelectedOutlineEditingHandles`、`SelectedOutlineCropControls`、`SelectedOutlineRotation`、`EasingEditorModal`;技能 `SKILL.md:7-12` |
| 时间线拖动裁剪、吸附、入出点 | `TimelineSequenceRightEdgeDragHandle`(「self-trim」/「ripple」)、`TimelineInOutDragHandler`;「Enable Snapping」 |
| 静音、音量 | `toggleMute`、`selectVolumeProp`、`AssetAudioVolume`、`AudioWaveform` |
| 增删、排序片段 | `Timeline/TimelineArrayField.js:179-210`:「Add item」、按索引删除、拖动排序 |
| 选择、上传音视频资产 | `Timeline/TimelineAssetField.js:128-193`:列项目 `public` 目录文件,带上传;`AssetSelectorModal`、`TimelineAssetDropIndicator` |
| 复制粘贴、删除 | `TimelineClipboardKeybindings`、`TimelineDeleteKeybindings` |
| 写法要求 | 技能 `SKILL.md:16-135`:`Interactive.withSchema({wrapInSequence: true})`、`InteractivitySchema`(含 `asset`、`array` 等)、相连合成、内联 `interpolate()` |
| 依赖仓里的同版本嵌套包(非本项目直接依赖,要用须先登记为依赖) | `@remotion/sdk`、`@remotion/studio-protocol`、`@remotion/captions`、`@remotion/web-renderer`、`@remotion/zod-types` 等在 `apps/node_modules/.pnpm`(均 4.0.534);`apps/node_modules/@remotion/` 直接可见的只有 12 个。其中 **`@remotion/web-renderer` = 「Render videos in the browser」**,见 §9.8 |

**差距在 MYStudio 这一侧**:现投影是固定的片段列表,没用数组字段也没有 `Audio`——今天在 Studio 里只能改已有镜头的变换/时长/裁剪/音量和字幕,加不了片段、加不了音频轨;章节音频(BGM/环境声/音效/闪避)不进投影,所以工作台外面才长出一堆音频面板。

## 4. Video ShotCraft「动效工作台」实证

| 项 | 事实 | 出处(盘上) |
|---|---|---|
| 是什么 | 一个自包含的制作能力库:157 张镜头配方卡、宣传片模板、组件与音频资产、六阶段工作流;基于 Remotion | `<App数据>/video-shotcraft-profile/content/SKILL.md` |
| 上游与许可 | `https://github.com/Vincentwei1021/video-shotcraft`,提交 `5ddbf52`;Apache-2.0 | `mystudio-video-shotcraft-manifest.json`;`LICENSE` |
| 本项目怎么用它 | 登记为视频工作流插件 `video-shotcraft`;只嫁接了 `vsc:*` 镜头配方进 Remotion 合成;**工作台未接** | `video-workflow-schema.ts:293`;`ATTRIBUTION-vsc.md` |
| 自述定位 | 「剪映式的成片后期台:多轨时间线 + 素材库 + schema 属性面板 + Remotion 实时预览 + 一键导出」;移植自 video-talkcraft | `workbench/README.md` |
| 技术形态 | Vite + React + zustand + Remotion Player 的独立网页(端口 5198);`npm run studio` 也能开 Remotion Studio | `workbench/README.md`「架构」;`workbench/package.json` |
| 素材库 | 素材(成片单元 + 工程 `public/` 里的图片视频)· 动效库(216 张 demo)· 音效(本片音频 + 149 个音效 + 5 首 BGM)· 背景;**点击=预览,拖到时间轨=添加** | `workbench/README.md`「能做什么」 |
| 时间轨 | 多轨道(上层盖下层,拖轨道头排序)、拖动、两端裁剪、跨轨、吸附、分割(S)、复制(⌘D)、删除、加轨道;导入成片时轨序=转场 > 字幕 > 叠加层 > 镜头 > 音乐 > 音效 | 同上;`workbench/GUIDE.md:100-103` |
| 属性面板 | 文案/颜色/字号/位置;通用片段属性:起点/时长/变速 0.25×–4×/裁入点/不透明度/缩放/位移 | `workbench/README.md` |
| 原生媒体 | 内置视频卡(`OffthreadVideo`)、图片卡(`Img`)、音频卡(`Audio`),文件取自 `staticFile` | `workbench/src/cards/media-cards.tsx:2`、`:19`、`:58`、`:91` |
| 数据模型 | 工程 JSON:`Project → Track → Clip`,时间量=帧;可导出/导入、撤销重做、自动保存 | `workbench/src/types.ts` |
| 接入一部成片 | 工程提供 `src/workbench.ts` 清单(镜头/转场/字幕/叠加/音乐/音效的 from/duration 与组件)即可一键拆成多轨;没有清单也能开,只是没有「导入」按钮 | `references/workbench.md` §2;`scripts/open.mjs` 头注 |
| 导出成片 | 顶栏「导出成片」→ dev server 内起 Remotion CLI 渲 MP4 到 `exports/` | `workbench/GUIDE.md:41` |
| 剪映工程导出 | 把 Remotion 时间线导成剪映草稿:底片按镜头切段、字幕为剪映原生文本轨、音效/BGM 各占独立音轨;**Mac 剪映专业版 11.2 实测通过,Windows 未验证**;需 `pyJianYingDraft` | `references/jianying-export.md`;`jianying-export/mac_draft.py`、`windows_draft.py` |
| 本机状态 | **从未运行过**:`workbench/node_modules` 不存在;`workbench/demosrc` 是断链(指向已不存在的临时目录);**本机未安装剪映** | 盘上实物 |

## 5. 两个现成工作台对比(都与 MYStudio 相关的事实)

| 维度 | Remotion Studio 4.0.534 | ShotCraft 动效工作台 0.1.0 |
|---|---|---|
| 出身 | Remotion 官方 | 第三方开源(Apache-2.0),React 源码在本机 |
| 本项目 | **已接入**(iframe、鉴权代理、渲染队列桥、投影与回写) | **未接入**(只移植了镜头配方) |
| 剪辑心智 | 「结构化代码 + 可交互编辑」:要先按它的 schema 写法写投影,才能增删/摆放 | 剪映式:素材库拖拽上轨、多轨、裁剪分割,开箱即用 |
| 摆放音视频 | 资产字段:从 `public` 目录选或上传 | 素材库拖拽;原生视频/图片/音频卡 |
| 渲染 | 已接 App 的持久队列(章节成片任务、证据、质检链) | dev server 内起 Remotion CLI;渲出的 MP4 目前与 App 的成片账目无关 |
| 回写 | 受限语法树解析回章节工程 | 工程 JSON(导入/导出) |
| 字幕 | 投影里的文本元素 | 字幕轨 |
| 剪映 | 无 | 有(需装剪映) |
| 成熟度 | 官方、已钉版、在役 | 库内 0.1.0;本机从未跑通 |
| 要让它「可用」还差什么 | 投影改写成可增删的写法(数组、`asset`、`Audio`)+ 回写解析器放行;去掉两道关卡 | 接入:把章节素材与清单喂给它、渲染结果回到 App 的成片账目、装依赖并跑通 |

**第三条路(备查)**:不接任何工作台,MYStudio 直接把章节导成**剪映工程草稿**(ShotCraft 库里有导出脚本,Mac 实测),用户在剪映里做后期——前提是本机装剪映,且后期工作离开 MYStudio。

## 6. 推荐

1. **不自绘后期工作台**(撤销上一版「迁入 ComfyUI、画布内自绘四区」的方案)。
2. 第四期改为「**接入现成工作台**」,先做一次**接入验证**(小任务):把 ShotCraft 动效工作台装依赖跑起来,拿一章真实素材(H3 单镜、配音、字幕)喂进去,导出一个 MP4,看画质、音画同步、字幕、耗时;同时用同一章在 Remotion Studio 里走一遍做对照。
3. 验证后由用户定用哪个。我的预判(未验证,仅供参考):ShotCraft 工作台更贴近「剪映式、拖拽上轨」,且是 React 源码可并入本项目;Remotion Studio 胜在已接渲染与证据链。两者不互斥——ShotCraft 工作台底层也是 Remotion。
4. 无论选哪个,ComfyUI 侧都只保留一个入口:「视频工作台」节点(改名「后期制作」)把本章素材备好,一键打开工作台;video-use、HyperFrames 两道关卡不再作为 H3 通道的前提。

## 7. 接入验证前要核实的

- ShotCraft 工作台的依赖能否在本机装上并跑通(它钉的是 Remotion 4.0.484,本项目是 4.0.534——并入时要对齐);`demosrc` 断链的影响范围(只影响 216 张动效卡,不影响原生媒体轨)。
- 它的导出是「dev server 内起 Remotion CLI」,渲出的 MP4 怎么回到 MYStudio 的章节成片账目(证据、哈希、质检)。
- 媒体文件必须放在工作台能读到的 `public/` 下(`staticFile`):章节素材在项目目录,需要链接或拷贝方案。
- 字幕时间、配音与背景音乐的闪避(对白时压低音乐)在工作台里怎么表达。
- 嵌入式会话下(经鉴权代理、只在 `127.0.0.1`)Remotion Studio 的「添加条目/上传资产」能否用;回写解析器放行 `Audio`/数组/`asset` 的改动量。
- Remotion 官方「Video editing」最佳实践正文(本机技能只有指针)。

## 8. 顺带发现(不属本议题,只备查)

- `apps/backend/comfyui/engine-sync.json:201-202` 仍列着 FreeVideo;策展清单已在 11-27 剔除(`f66733ce`)、Win 侧已按用户令停用。两处口径不一致,**未改**。
- `video-shotcraft-profile` 在新旧两个 App 数据目录里各有一份,`contentRoot` 都指向旧目录。
- 本机未安装剪映。

## 9. 收敛设计:并入 ComfyUI、退役外部插件(2026-11-28 第五轮)

用户原话见本档头注末条。**结论:可以。** 本节取代 §6 的「先验证再二选一」——用户已定向;做法按本机实物逐项核对如下。

### 9.1 「全部转成 ComfyUI 代码」按实物拆成三类

| 库里的东西 | 体量(本机 `content/`) | 性质 | 处置 |
|---|---|---|---|
| 动效工作台 `workbench/` | 源码 5065 行、39 件(cards 796 行、panels 899、preview 241、remotion 118、timeline 454);目录共 1.8 MB | React + zustand + Remotion Player 的网页程序 | **并入** |
| 镜头配方 `vsc:*` | — | 代码 | 10-10 已移植进仓库(`electron/rendering/plugins/remotion/composition/recipes/`),在役,不动 |
| 宣传片知识库:`demos/`、`template/`、`gallery/`、`assets/`、`references/`、`agents/`、`jianying-export/` | 5.1 + 8.0 + 2.3 + 36 + 0.9 MB,合计约 53 MB | 157 张镜头卡、模板、画廊、音效库(149 个音效 + 5 首背景音乐)、方法论文档、剪映导出脚本 | **不并入**(C20 已裁);退役时备份封存 |

### 9.2 并入可行性逐项核对

| 问题 | 核对方法 | 结果 |
|---|---|---|
| 能不能逐行改写成 ComfyUI 原生扩展代码 | 看自研扩展的写法与前端框架 | **不合适**:自研环节节点全是原生 JS;本版前端(1.59.6)不把 Vue 暴露给扩展;工作台是 React,预览器(Remotion Player)是 React 组件 |
| ComfyUI 能不能提供节点包自带的网页 | 读 `server.py` | **能,官方机制**:`server.py:1353-1354` 对每个带 `WEB_DIRECTORY` 的节点包执行 `web.static('/extensions/' + name, dir)`,整个目录原样提供、不限文件类型。(`/extensions` 列表接口 `:423-435` 只列 `.js`,那是给自动加载用的,不是提供范围) |
| 节点包里有没有自带页面的先例 | 全深度找 `my_nodes/web` 下的 html 件与内嵌网页用法 | **没有**:html 件 0;唯一的「iframe」字样在第三方库 `stage-ui/vendor/markdown-it.min.js` 内部,不是用法 → 首例,要专门验证 |
| 打包工具本项目有没有 | 读 `apps/package.json` | 有:Vite 8.3.2(`:161`)、`@vitejs/plugin-react` 6.1.1(`:143`)。它自己是 Vite 6 + 插件 4,自带 `build: tsc -b && vite build` 脚本 |
| 页面依赖哪些服务端 | 搜 `src/` 里的 `/api/` | 只有导出一组(`/api/export`、`/api/export/:id`、`…/reveal`,`App.tsx:56/66/90`),其余全在浏览器内 |
| 导出怎么做的 | 读 `vite.config.ts:36-165` | 开发服务器中间件:收到工程 JSON → `rsync -aL` 把 `public/` 解引用成真实目录(Remotion 静态服务器拒绝符号链接)→ `spawn node_modules/.bin/remotion` 渲 `src/remotion/index.ts`(`:79-84`),输出 `exports/<名>-<时间>.mp4`。**依赖它自己的 node_modules(Remotion 4.0.484)** |
| 合成怎么登记 | 读 `src/remotion/Root.tsx` | `Main` 合成吃 `{project, renderExact}`,另有「导入后」「原合成」对照项与每张卡各一个合成 |
| 依赖差多少 | 逐包查 `apps/node_modules` | Remotion 系 5 个包 4.0.484 → 本项目 4.0.534;`@remotion/google-fonts`、`@remotion/zod-types` 本项目未装;React 19.2.7 → 19.3.0;three 0.185.1 → 0.186.1;zustand 5、`@react-three/fiber` 9 已装 |
| 本项目合成入口能不能加 | 读 `composition/entry.tsx` | 现登记 3 个合成(`:104-125`);并入=再加一个,与现有同一棵入口树 |
| 仓库里 `video-shotcraft` 的引用面 | 全仓搜(排除 node_modules、dist、out) | **23 个源文件**:插件登记/运行时/IPC/设置面 8 个(`video-workflow-runtime.ts` 35 处、`video-workflow-runtime-manager.ts` 28、`video-workflow-ipc.ts` 15、IPC 契约、schema、validators、`renderer-router.ts`、`RenderingSettingsTab.tsx`)+ 测试 3 个;镜头配方与出处相关约 10 个(并入后不动);另 `docs/` 2 件、`.trellis` 任务档 |
| 动效卡库能不能重建 | 看 `workbench/demosrc` | **不能**:断链(指向已不存在的路径);`scripts/gen-index.mjs`(`predev`/`prebuild`/`prepare` 都跑)靠它生成动效与素材索引——216 张 demo 卡本机本来就重建不出来 |
| 打包产物能不能到引擎家 | 读 `plugin_manager.py` | **能**:`sync_my_nodes()`(`:1732-1756`)把 `apps/backend/comfyui/my_nodes` 整目录硬拷到 `<引擎家>/custom_nodes/my-nodes`(只排除 `__pycache__`、`.pyc`、`tests`),不限文件类型;引擎启动前 `my_nodes_drifted()`(`:1768-1794`)按内容比对漂移、自动补同步。引擎同步链对 `my-nodes` 恒跳过(`service.py:386-387`),它只归这条链管 |

### 9.3 并入后的结构(两套)

| 套 | 管什么 | 动不动 |
|---|---|---|
| Remotion | 渲染引擎(4.0.534;持久队列、证据、质检)+ Remotion Studio(已接入) | 不动;**默认路线不经过 Remotion Studio**,节点上留按钮作可选入口(C19 已裁);并入的工作台合成不加进入口(仅回退路线 (a) 时才加) |
| ComfyUI | 分镜画布 + 「后期制作」节点 + 并入的 ShotCraft 工作台 | 新增:工作台源码、构建、页面承载、桥动作 |

退役两件(并入版跑通并验收之后):App 壳上的自制「视频工作台」页(`WorkbenchTab.tsx`;独有逻辑迁到节点载荷与桥动作,逐区块去处见工作台档 §7);外部 `video-shotcraft` 插件(登记面 8 个源文件 + 3 个测试;数据面=App 数据目录新旧两处各一份 profile,先备份再删)。`vsc:*` 配方与 `ATTRIBUTION-vsc.md` 留在仓库。

### 9.4 三处必须改走本项目链路

1. **导出**(C21 已裁:路线 (b)):在工作台里一键出片、全程不进 Remotion Studio;页面 → 现有桥(`bridge-action.js` 的 `postAction`)→ App 把工作台工程翻译回章节工程 → 现有章节合成经现有渲染链出片。候选(C22,待验证):页面用官方浏览器内渲染自己出片,不再经过 App 的 Remotion 渲染链(见 §9.8)。工作台合成不加进 `composition/entry.tsx`(仅回退路线 (a) 时才加)。
2. **素材**:改用章节素材地址,不再依赖它的 `public/`(`staticFile`,`media-cards.tsx:19/58/91`)。
3. **存盘**:时间线经 App 落库;节点包不直接写清单/分片(铁律 11)。

### 9.5 顺序、量级

- **顺序**(用户规则:替代方案跑通前不删):C17 接入验证 → 正式并入(外部插件与自制页都还在,可对照)→ 用户验收并入版 → 退役自制工作台页 → 退役外部插件。
- **接入验证(C17)六个点**:① 源码在本项目构建里能否打包并跑起来(对齐 Remotion 4.0.534、补两个包、剔除动效卡库);② 产物放进节点包网页目录,能否由 ComfyUI 提供、在画布内铺满视图里打开、关闭后画布原样;③ 一章真实素材(H3 单镜、配音、字幕、音乐)喂进去,时间线显示正确;④ 工作台工程与章节工程双向翻译是否无损(定 C21 是否维持);⑤ 导出接到 App 渲染链出一个 MP4,证据与质检照常落账;⑥ 试官方浏览器内渲染:工作台页面自己导出一个 MP4(画质、声音、速度、能承受的片长;定 C22)。
- **量级**(验证前的粗估):接入验证约半天;正式并入 3–5 个工作日;退役两件另估。

### 9.6 裁定(用户 2026-11-28)与候验证项

| # | 事项 | 结论 |
|---|---|---|
| C19 | 并入后日常剪辑以哪个时间线为准 | **已裁(用户两次明确)**:默认路线=并入的工作台(ComfyUI 自己的这份 video-shotcraft);Remotion Studio 不作默认、不作必经步骤,节点上留按钮,真想走可进 |
| C20 | 宣传片知识库(约 53 MB)搬不搬 | **已裁**:不并入;退役时整库备份封存 |
| C21 | 成片从哪条线出 | **已裁(「按建议」)**:路线 (b)——工作台只做编辑,翻译回章节工程,由现有章节合成出片;C17 第 ④ 项不成立则回路线 (a) 并报用户 |
| C22 | 若浏览器内出片可行,导出是否改为工作台页面自己出片 | **候验证**:可行则改(不再经过 App 的 Remotion 渲染链),以 C17 第 ⑥ 项为准 |

### 9.7 仍未核实的

- Windows 侧同一页面与渲染桥;装机包带这些产物的方式(入库还是打包前构建)。
- 页面挂在子路径下时 Remotion `staticFile` 的根路径(改用绝对素材地址后应无关,验证确认)。
- 画布内铺满视图承载内嵌网页时的键盘快捷键冲突(工作台有 S 分割、⌘D 复制等)与焦点进出。
- 「一键生成所有视频」与「章流水线」的编排未逐行读;并入详细设计前读清。
- 浏览器内渲染在本项目网页视图里的能力(编码器、WebGL、片长与内存、与节点渲染器的画质一致性、速度)。

### 9.8 第六轮补查(2026-11-28):打开方式与浏览器内渲染

用户两句见本档头注末两条。

| 问题 | 核对方法 | 结果 |
|---|---|---|
| 现在切到工作台,ComfyUI 画布会不会被卸载/重载 | 读 `studio/index.tsx` 的页签定义 | 分镜画布页签 `forceMount`(`:443-444`),常驻、切走只隐藏;「单镜图片工作流」页签(`:460`)非常驻,切入才挂载、切走即卸载,回来要重载;工作台页签(`:467`)自身按需挂载 |
| 现在打开 Studio 前有没有「覆盖」 | 读 `remotion-studio-service.ts:43-45` | 投影落盘位=`<studioRoot>/<projectId>/chapter-projection.tsx`,每次准备都重写 |
| 并入后打开工作台要不要卸载/覆盖/重载 | 按承载方式推(未实跑) | **都不要**:工作台页面由 ComfyUI 静态挂载提供,按需载入画布内铺满视图这一层;不碰工作流、不换画布、不重载页面、打开不写文件。已写成验收 AC13,并入后真机量 |
| 工作台能不能自己出片、不回到 App 的 Remotion 链路 | 找本机有没有官方的浏览器内渲染 | **有候选,未跑过**:`@remotion/web-renderer` 4.0.534,自述「Render videos in the browser」;是 `@remotion/studio`、`@remotion/cli`、`@remotion/bundler` 的依赖(`apps/node_modules/.pnpm/`),不是本项目直接依赖(`apps/node_modules/@remotion/` 下直接可见 12 个包,不含它)。接口:`renderMediaOnWeb`(入参=合成、`inputProps`、容器、视频/音频编码、码率、帧范围、缩放、静音、采样率、进度、中止信号、硬件加速、输出目标或可写流;返回 `getBlob()`)、`renderStillOnWeb`、`canRenderMediaOnWeb`(能力探测,报 `webcodecs-unavailable`/`webgl-unsupported`/编码器不支持等)→ C17 第 ⑥ 项、C22 |
| 「让 ComfyUI 节点包自己起 Remotion 节点渲染器」这条路通不通 | 搜引擎启动与节点包里的 Node 接线;看 App 怎么起渲染 | **今天不通**:App 的 Remotion 渲染跑在 Electron 的工具进程里(`remotion-render-utility.ts:179`、`remotion-browser-utility.ts:172` 的 `fork`);引擎进程与自研节点包里没有任何 Node 入口。要走这条路得给引擎另铺 Node 运行时,不取 |
| 它自带的导出依赖什么 | 读 `vite.config.ts:36-165` | 开发服务器中间件 + 自带 `node_modules`(Remotion 4.0.484)+ `rsync` + `spawn remotion`;并入后这一整段不用 |

**「就不用渲染怎么回到 Remotion 了」怎么落的**:用户同日第三句已澄清——指人走的路线:「comfyui中默认不走这个 Remotion studio 了后期制作,要走这个comfyui自己的video-shotcraft…但是要有按钮,如果真想走 Remotion studio 也可以」。落法:默认路线=并入的工作台,全程不进 Remotion Studio(AC14);「后期制作」节点上留「Remotion Studio」按钮作可选入口(AC15)。后台仍按路线 (b);C22 只关乎后台是否改为浏览器内出片。

补一条关于 Studio 按钮的事实:现在 Studio 以 iframe 嵌在 App 页面里(`NativeRemotionStudioHost.tsx:46`),会话按项目/章/修订号由 App 启动;我方 Studio 代码里搜不到限制嵌入的响应头,Studio 服务自身是否设置未核——从 ComfyUI 页面里打开它,机制上与今天同类,并入时实测。

## 10. 班长对照件(2026-11-28 用户给证并裁定:不推翻已裁方案,作参考)

> 用户原话:「你看一下班长哪个云盘,就有这个东西,类似这个后期制作的,本插件包已开源 github.com/alinuo666/ComfyUI-Banzhang-All.git,使用群里最新的插件和工作流链接 pan.quark.cn/s/e939a21ff92f?pwd=25px,你实际看看吧」;看过后:「不推翻,是让你参考」。

**来源(1128 实开实读)**:GitHub 仓库(GPL-3.0,11-23 仍在更新,面向 MiniMax H3 的中文一站式插件包);夸克盘「班长」夹:custom_nodes(插件本体 59 项)/工作流 9 件/老版插件 51 件/models 19 件/桌面客户端/免责声明——插件包当晚 20:55 更新、三采工作流 21:31 上传。盘内工作流与我们产线高度镜像:minimax h3-三采-1128、qwen-image_2.1 全能编辑、moss_image_t2i、YuE2 智能乐谱、ace 音乐生成。

**其「成片工作台」实拍**(截图存本档 refs/banzhang-workbench-1128.png,源自微信群推广图,微信临时路径会失效已抢救入档;视觉复核在案):
- 段级时间线:多段视频缩略片段 + 整条音频波形轨 + 播放头/时间标尺;段操作=保留头尾/取消接续/跳过/复制/插段/删除;
- 成片监视器(预览+帧率徽标);「第 N 段」参数面板=时长滑块(秒/帧双示)、图片/视频参考、放大重绘、抽帧、首尾帧/多参考模式;
- 采级出片开关:一采/二采/已用三采成品;工具条=总览/裁切/全部渲染/导出成片/推送整片/推送整片潜空间/历史;
- 底部状态=段已渲染计数+全片时长;提示「导出将用『三采最终成品』」。
- 定性:**段级生成驾驶舱一体的时间线工作台**(每段=一次 H3 生成),非媒体素材库 NLE;术语与我们 H3 产线同语言。

**对第四期详细设计的参考价值(交互范式,非代码)**:
1. 段/接续/插段/保留头尾的段操作词汇表——适配我们「分镜→单镜→成片」的段模型;
2. 「一采/二采/三采成品」采级开关——对应我们三段链(一采960→二采TaoMate→三采ReCaVSR)的出片档位选择;
3. 成片监视器+波形轨+段已渲染计数的进度表达;
4. 「导出成片/推送整片(潜空间)」双通道出口。
**红线:GPL-3.0 传染——其代码不得嫁接进本仓库**;交互设计参照不受限(ShotCraft=Apache-2.0 无此问题)。它替代不了已裁的 ShotCraft NLE 并入(无素材库/多轨/任意裁剪),两者互补。
