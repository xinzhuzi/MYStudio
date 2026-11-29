# C17 接入验证报告:ShotCraft 工作台并入 ComfyUI(六点核查)

- 验证日期:2026-11-29(晨)
- 验证人:C17 子代理(只验证不转正;未改任何产品代码、未动引擎家与装机面、未 push)
- 依据:design.md §8.9.2–§8.9.6、选型档 §9.2/§9.5/§9.8(prd R12/C19–C22)
- 沙盒:`research/c17-sandbox/`(不提交);截图与产物:`research/shots-c17/`(提交)
- 总判:**六点中 ①②③④⑥ 过,⑤ 未做(需正式并入,最小接法见 §5)。并入可行;四个并入必改点在案(见 §7)。**

## 0. 源码与素材的实物基础

- 工作台源码真源:`~/Library/Application Support/漫影工作室/video-shotcraft-profile/content/workbench`(commit 5ddbf52,manifest 在档)。拷入沙盒 `c17-sandbox/workbench/`,后续手术全在沙盒。
- `demosrc` 符号链接断链(指向已不存在的 staging 路径)——与选型档 §9.2「动效卡库本机重建不出来」一致;`src/cards/demo-index.ts`、`demoMeta.ts`、`mediaManifest.ts`、`projMeta.ts` 四个生成件在真源里**本就不存在**(由 gen-index 生成),沙盒手术按生成格式写桩。
- 真章节工程:**本机唯一一份真 EditingProjectV1** 在 7 月的渲染任务档里:
  `~/Library/Application Support/漫影工作室/media/studio-render/timeline-jobs/timeline-…-chapter-001-…-9374/editing-project.json`
  ——3 轨(主画面 video 43 / 逐镜口播 voice 43 / 字幕 text 43)、129 镜、renderSettings 1920×1080@30fps。同目录有 subtitles.srt、render-plan.json 与 27MB 章成片 output.mp4(该工程自己的渲染产物)。
- **H3 单镜视频本机不存在**(如实记):`IP/MA` 全库与 App 数据目录 0 个章节 mp4;7 月工程引用的 `道劫_EP01_scene_*.mp4` 已随旧管线迁移失联;现行 `remotion/chapters/chapter-001.json`(rev 59)19 镜的 visualSource 全是分镜静图(motion: static);11-28 章视频战役报告 `apps/output/automation/chapter001-video-report.json` 显示生成被 `MYSTUDIO_IMAGE_GENERATION_FROZEN=1` 冻结。③ 用**同章真章成片 output.mp4** 替代视频槽位(几何全部来自真工程,见 §3)。

## 1. ① 源码对齐 Remotion 4.0.534 构建——过

沙盒手术(全部记录在案,即并入清单):

| 改动 | 内容 |
|---|---|
| package.json | remotion/@remotion/player/@remotion/google-fonts/@remotion/zod-types → 4.0.534;react/react-dom → 19.3.0(=本项目);zod → 4.6.7;**剔除** @remotion/motion-blur、@remotion/three、@react-three/fiber、three(src 零引用,纯 demo 依赖);vite → 8.3.2、@vitejs/plugin-react → 6.1.1(=本项目工具链);删除 gen/prepare/predev/prebuild/prestudio 四个 gen-index 钩子 |
| 剔除动效卡库 | 删 `src/cards/demoCards.ts`;`registry.ts` 去 DEMO_CARDS;`LibraryPanel.tsx` 的 DEMO_CATEGORIES 改从 demoMeta 桩取;`demoProject.ts` 两张 demo: 卡换 text-basic |
| 生成件桩 | `demoMeta.ts`(四导出空集)、`mediaManifest.ts`(三空清单)、`projMeta.ts`(未链接态)——与 gen-index 输出同形 |
| vite.config.ts | `base:"./"`(**必改**:默认 base:'/' 产出 `/assets/…` 绝对引用,子路径挂载必 404);optimizeDeps 去 motion-blur |
| index.html | 注入 `window.remotion_staticBase = <本页目录>`(remotion 4.0.534 `static-file.js:48-53` 读它;不设则 staticFile 产出根相对路径,子路径下素材 404——实测先 404 后修好) |

命令与输出(`c17-sandbox/workbench/`):

```
$ npm install   → added 29 packages in 13s(装后逐包核对:remotion 4.0.534 /
  @remotion/player 4.0.534 / @remotion/google-fonts 4.0.534 / @remotion/zod-types
  4.0.534 / react 19.3.0 / vite 8.3.2 / @vitejs/plugin-react 6.1.1)
$ npm run build → tsc -b && vite build
  ✓ 56 modules transformed.
  dist/index.html 0.42 kB │ dist/assets/*.css 15.08 kB │ dist/assets/*.js 639.76 kB
  ✓ built in 92ms(加 base:"./" 重建:✓ built in 96ms,引用变 ./assets/…)
```

「跑起来」的证明随 ③:构建产物在子路径 `/extensions/my-nodes/web/workbench/index.html` 下完整加载运行(控制台唯一 404=favicon)。

## 2. ② ComfyUI 承载(server.py:1353 静态挂载)——过

**只读核验(引擎家两处都读了,未写一字节):**

- 活跃引擎家=`/Users/zhengbingjin/Project/IP/漫影工作室/comfyui`(引擎日志 `comfyui_17001.log` 载 my-nodes 从该路径加载;App Support 下那份是旧家)。`ComfyUI/server.py:1353-1354`:
  ```python
  for name, dir in nodes.EXTENSION_WEB_DIRS.items():
      self.app.add_routes([web.static('/extensions/' + name, dir)])
  ```
- `nodes.py:2299-2302`:节点包模块声明 `WEB_DIRECTORY` 即整目录挂载;仓库侧 `apps/backend/comfyui/my_nodes/__init__.py:208` 已声明 `WEB_DIRECTORY = "./web"`(机制对 my-nodes 已生效,非空想)。引擎日志另有第三方包先例:`Automatically register web folder web for was-node-suite-comfyui`、`js for comfyui-jzl-minimax-h3`。
- **发现(aiohttp 默认行为)**:`web.static` 走 `StaticResource(follow_symlinks=False)`(aiohttp 3.14.5 源码实读)——**指向节点包目录外的符号链接一律 404**(实测:包内相对链 200,链到 IP/MA 的 wav 404)。并入含义:打包产物与素材必须是包内真文件;章节素材不能靠 symlink 进节点包网页目录。

**最小本地静态服务模拟**(`c17-static-server.py`,与引擎同一 aiohttp `web.static` 机制挂 `/extensions/my-nodes`,不碰引擎家),curl 实测:

```
200 text/html        426B   /extensions/my-nodes/web/workbench/index.html
200 text/javascript  639764B /extensions/my-nodes/web/workbench/assets/index-*.js
200 video/mp4        27434467B /extensions/my-nodes/web/workbench/media/ch01.mp4
200 audio/vnd.wave   340138B  /extensions/my-nodes/web/workbench/media/ch06.wav
```

浏览器(Playwright Chromium)在子路径加载运行正常——「画布内铺满视图里打开、关闭后画布原样」属 ComfyUI 前端承载层(AC13),超出本沙盒范围,未测,并入后真机验。

## 3. ③ 一章真实素材进时间线——过(视频槽用同章真章成片替代,H3 单镜本机无,如实记)

素材(全部只读取用,拷贝进沙盒):真 EditingProjectV1(129 镜几何)+ 章成片 output.mp4(真章渲染产物,替代已失联的 5 个分镜 mp4 槽位)+ 现行库 95 个真配音 wav 取 43(IP/MA remotion/audio/chapter-001)+ 真字幕文本(工程字幕轨原文)。经 ④ 探针翻译成工作台工程(33KB JSON),走应用自带 Import 流程注入。

DOM/网络级读数(Playwright 实测):

```
轨: [字幕 43] [配音 43] [镜头 43];工程名显示「道劫 · chapter-001 自动剪辑」
clip 宽度: 252/228/228/240/228px,首两镜比 1.105 = 126f/114f(精确),镜间 gap=0
视频: <video src="…media/ch44.mp4#t=0,4.2" readyState=4 1920×1080>(真章成片,#t 窗=分镜1时长)
音频: <audio src="…media/ch01.wav" readyState=4>(真配音)
媒体请求: ch44.mp4→206 Partial Content;ch01.wav→206(且 URL 带子路径前缀=staticBase 钩子生效)
字幕: span「傍晚,金水河码头被太一宗火印压醒。」在场;推到第 10 帧后 opacity=1;
      DOM 序 132 > 视频层 124 → 字幕盖视频(z 序正确;直译轨序会反,见 ④)
键盘: Shift+ArrowRight 播放头 +10 帧(140→160px)——子路径页快捷键可用
```

截图:`research/shots-c17/c17-3-chapter-timeline.png`、`c17-3-final-verify.png`。

**结论**:一章真实素材进时间线,轨/镜/时序/标签/层序/媒体解码全对。H3 单镜 mp4 与章成片对播放器是同类 h264 资源,链路无差别;但「H3 单镜素材本体」未在本机验过,报告如实记(见 §6 拦路石)。

## 4. ④ 工作台工程 ↔ 章节工程双向翻译——过(零差异)

探针:`c17-sandbox/c17-translate-probe.mjs`(自含 Node 脚本,即路线 (b) 翻译器原型)。真工程实测:

```
$ node c17-translate-probe.mjs <真editing-project.json> probe-out
[pre] us→帧对齐检查: 0 个字段不对齐(>1us 误差)   ← 387 个 us 字段全部 30fps 帧对齐
[fwd] 章节 3 轨 / 129 镜 → 工作台 3 轨 / 129 clip;素材映射 48 条
[back] 回译 3 轨 / 129 镜;比对 clip 对 129
[cmp] 字段差异数: 0
RESULT: PASS(双向翻译无损)  (exit=0)
```

比对字段(路线 (b) 契约):轨 kind/顺序/镜序、startUs/durationUs/trimStartUs/speed/volume/muted/name、source.kind/path/text、fps/宽高/工程名。产物:`probe-out/{workbench-project.json, chapter-roundtrip.json, workbench-asset-map.json}`。

**两个并入必改点(探针抓出来的)**:

1. **轨序换轴**:章节轨序=自下而上(主画面最底、字幕最顶);工作台 `Composition.tsx:22-23` `[...tracks].reverse()` 后渲染=tracks[0] 最上层。直译不反转 → 镜头层盖住字幕(实测 DOM 序反了);探针前向反转+回译反转后归零。并入翻译器必须做这次换轴。
2. **字幕镜的 volume=0/muted=true**:章节构建器按 kind 写死(`editing-project-projection.ts:186-192`)。工作台文字卡不吃这两个 props,但回译要字段级还原,须随 props 携带(保留名,组件忽略)。

**C21 维持**:路线 (b) 成立——翻译无损,回译后的 EditingProjectV1 与原工程语义全等。

## 5. ⑤ 导出接 App 渲染链——未做:需正式并入

接上 App 渲染链必须动产品/引擎侧代码(页内导出按钮改调桥、App 新增动作分发与翻译器、接渲染队列),超出本验证权限,未做。已核实的接线点(全在案):

- 页面侧:工作台导出现在是 dev-server 中间件(`App.tsx:56/66/90` 三处 `/api/export` fetch;`vite.config.ts:27-162`),并入后整段退役;改调现有桥 `my_nodes/web/bridge-action.js:89` `postAction(kind, note, button, originProjectId, originEpisodeId, originNode)`。
- App 侧:`ComfyCanvasStudio.tsx:21` `consumeComfyBridgeActions` → `comfy-bridge-action-consumer.ts` 按 kind 分发(新增如 `workbench-export`);处理器里跑翻译器(§4 探针为基)生成 EditingProjectV1。
- 渲染:交现有章节时间线渲染链(渲染队列/证据/质检不变;任务档结构=editing-project.json+render-plan+output.mp4+result.json,即 §0 那份真档的来处)。
- **最小接法**(三步,全增量不动在役路径):① my-nodes 网页目录加入构建产物+素材路由(真文件,见 §2 symlink 限制);② App 桥动作分发加 `workbench-export` kind,调翻译器+现有渲染 IPC;③ 页内 ExportButton 换 postAction。素材地址若嫌包内拷贝重,可走 C22(§6)直接浏览器出片,成片交 App 落库登记。

## 6. ⑥ @remotion/web-renderer 浏览器内渲染——过(C22 技术可行,带组件改造条件)

探针页:`c17-sandbox/webrender-probe/`(npm 装 @remotion/web-renderer/@remotion/media 4.0.534),同一静态模拟子路径下跑(Playwright Chromium 158,UA Chrome/158)。

**canRenderMediaOnWeb(五组全绿,零 issue)**:

```
mp4/h264+aac 1920×1080  canRender=true issues=[]
mp4/h265+aac 1920×1080  canRender=true issues=[]
mp4/av1+aac  1920×1080  canRender=true issues=[]
webm/vp9+opus 1920×1080 canRender=true issues=[]
webm/vp8+opus 640×360   canRender=true issues=[]
```

**真渲染(浏览器内出真 MP4,已捞存档并 ffprobe 独立复核)**:

```
[render] mp4/h264+aac 640×360×90f:成功 blob=210KB type=video/mp4 耗时 774–968ms 回放 3.07s
  —— 内容=真分镜静图(S01-lens-v3.png)缓动缩放 + 真配音 wav
  ffprobe: h264 640×360 + aac,duration 3.072s,215481B(research/shots-c17/c17-6-webrender-output.mp4)
[对照] OffthreadVideo:失败(如文档所料)Error: <OffthreadVideo> is not supported in
  @remotion/web-renderer. Use <Video> from @remotion/media instead.
[正面] @remotion/media Video + 真章成片 mp4:成功 80KB video/mp4 耗时 268ms
```

**结论与条件**:C22(页面自己出片、不经 App 渲染链)在本浏览器**技术可行**,含 h264+aac 全高清编码能力。两个硬条件:① 工作台媒体卡必须把 `OffthreadVideo`/remotion `Audio` 换成 `@remotion/media` 的 `Video`/`Audio`(`media-cards.tsx:19/58/91`——与设计已标的素材行同一处改动;本项目已装 @remotion/media 4.0.534);② 未测项:装机 App 网页视图(Electron)里的编码器能力、章级 1080p 全长的速度与内存、与节点渲染器的画质一致性(本沙盒只测到 640×360×90f/1080p 能力探测)。

## 7. 总判:并入可行性与拦路石

**并入可行**(选型档 §9.2 各项判断全部经实物复核成立)。六点读数:①②③④ 过、⑤ 未做(需正式并入,最小接法三步在 §5)、⑥ 过(C22 可行带两条件)。

并入详细设计必须吸收的本轮实证(拦路石清单):

1. **vite base 与 staticFile 根路径**:`base:"./"` + `window.remotion_staticBase` 注入缺一不可,否则子路径下资产/素材 404(①②实测)。
2. **静态挂载拒包外符号链接**(aiohttp follow_symlinks=False):产物与素材须包内真文件或另行给地址(②实测)。
3. **staticFile() 4.0.534 对 http(s)/绝对路径直接抛错**(`static-file.js:76-92` 实读):改用绝对素材地址时媒体卡不能再包 staticFile,或统一走 staticBase 前缀。
4. **翻译器两处必改**:轨序换轴(工作台 tracks[0]=最上层)、字幕镜 volume/muted 按 kind 还原(④实测)。
5. **C22 组件改造**:媒体卡换 @remotion/media 的 Video/Audio(⑥实测,OffthreadVideo 必炸)。
6. **H3 单镜素材缺口**:本机无章节 mp4,并入后首轮真机验证需先有三采成品(或从 Windows 库受控拉回,另走流程)。
7. 画布内铺满视图承载、快捷键冲突/焦点进出(AC13/§8.9.6)未在本次范围,并入后真机验。

证据索引:沙盒 `c17-sandbox/`(workbench 手术版、c17-translate-probe.mjs、c17-static-server.py、webrender-probe/、probe-out/、static-server.log);截图与产物 `research/shots-c17/`(4 件);引擎与库全程只读。
