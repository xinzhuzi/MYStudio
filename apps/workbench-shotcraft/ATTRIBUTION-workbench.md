# ATTRIBUTION — 后期制作工作台(并入版;源出 video-shotcraft 的动效工作台)

> 任务:`.trellis/tasks/11-29-shotcraft-workbench-comfyui-merge`(第四期 P1「源码落位与构建」)。
> 页面标题与可见文案不出现来源名(C16);来源与许可证只记在本文件与同目录 `LICENSE`。

## 来源

- **上游仓库**:<https://github.com/Vincentwei1021/video-shotcraft>
- **钉死 commit**:`5ddbf521038b0a7accfb6dc1e0a9eb29c67277ab`。取自本机插件库
  `~/Library/Application Support/漫影工作室/video-shotcraft-profile/profile.json` 的 `sourceCommit`;
  源目录为同级 `content/workbench/`(上游 `package.json` 版本 0.1.0)。
- **上游许可证**:Apache License 2.0。全文见同目录 `LICENSE`,逐字节拷自 `content/LICENSE`
  (sha256 `b2ce9877a55547ada9b870150664d1468ff777e67cc9888806a73927d31c5771`,附录版权行
  `Copyright 2026 Wei Yihao` 原样保留)。本包对上游代码的修改与再分发依 Apache-2.0 第 4 条进行:
  保留许可证与版权声明;改动过的文件在文件头注明「并入漫影工作室时已修改」,改动逐条列在下文。
- **改动部分的许可**:本仓库对并入代码的修改与新增件随仓库整体以 AGPL-3.0-or-later 发布;
  上游原始代码仍依 Apache-2.0。
- **本仓库角色**:ComfyUI 节点包自带的「后期制作」页面源码包。构建产物入库
  `apps/backend/comfyui/my_nodes/web/workbench/`,随节点包进引擎家,由 ComfyUI 以
  `/extensions/my-nodes/workbench/index.html` 提供(URL 根=WEB_DIRECTORY 即
  `my_nodes/web/`,目录名 `web` 不进 URL;引擎 `server.py:1354` 挂载 + `nodes.py:2299-2302`,
  1130 复核裁定,本件首版多写了一段 `web/`)。并入后由本仓库维护,不再跟上游。

## 文件对照(上游 `content/workbench/` @ 5ddbf521 → 本包)

| 上游路径 | 本包路径 | 处置 |
| --- | --- | --- |
| `LICENSE` 同级 `content/LICENSE` | `LICENSE` | 原样 |
| `src/time.ts`、`src/playerRef.ts`、`src/vite-env.d.ts` | 同名 | 原样 |
| `src/cards/inkpress/caption-strip.tsx` | 同名 | 原样(保留卡 `inkpress-caption`,字幕) |
| `src/types.ts` | 同名 | 修改:去掉主题与成片清单字段(`themeId`/`themeColors`/`source`) |
| `src/cards/types.ts` | 同名 | 修改:去掉 demo / 主题专用字段,新增 `cardProps` |
| `src/cards/registry.ts` | 同名 | 修改:注册表收到保留卡闭集三张;无原型对象 |
| `src/cards/media-cards.tsx` | 同名 | 修改:去掉图片卡,只留 `video-clip` 与 `audio-clip` |
| `src/store.ts` | 同名 | 修改(重写外壳,动作体保持上游语义):工程只在内存、初始为空、fail-closed 载入校验 |
| `src/App.tsx` | 同名 | 修改:去演示重置 / JSON 导入 / 本地文件入口,加空态,面板偏好只在拖动时写 |
| `src/i18n.ts` | 同名 | 修改:标题与文案换名,去掉演示库 / 主题 / 清单词条,存盘键改名 |
| `src/styles.css` | 同名 | 修改:去掉素材库网格 / 预览模式 / 主题面板样式,加空态样式 |
| `src/panels/Inspector.tsx`、`src/timeline/ClipView.tsx`、`src/timeline/Ruler.tsx` | 同名 | 修改:改经 `useChapterProject` 取工程,去主题取值 |
| `src/timeline/Timeline.tsx` | 同名 | 修改:另去掉素材库 → 时间轨的拖放 |
| `src/panels/LibraryPanel.tsx` | 同名 | 修改(重写为空态面板):外部素材库不带入 |
| `src/preview/Composition.tsx` | 同名 | 修改:去主题取值 |
| `src/preview/PreviewPanel.tsx` | 同名 | 修改:去素材点击预览,关掉播放器音量偏好持久化 |
| `src/main.tsx` | 同名 | 修改:仅头注 |
| `index.html` | 同名 | 修改:标题换名、加特征串、注入 `window.remotion_staticBase` |
| `tsconfig.json` | 同名 | 修改(JSON 件无法带注释,改动记此):去 `allowImportingTsExtensions`,排除行为例 |
| `vite.config.ts` | 同名 | 重写:只留 React 插件与静态构建配置(dev server 导出中间件、外部工程别名不带入) |
| — | `package.json`、`package-lock.json`、`scripts/build.mjs`、`.gitignore`、`src/workbench.contract.test.tsx`、本文件 | 本仓库新增 |

**不并入**(评修保留卡闭集之外的全部):`src/cards/inkpress/{title-card,digit-roll,flash-cut}.tsx`、
`src/cards/background-cards.tsx`、`src/cards/projectCards.ts` 与 `src/cards/manifest.ts`(成片单元卡)、
`src/cards/text-basic.tsx` 与 `src/cards/shared.tsx`、`src/demoProject.ts`(演示工程)、
`src/cards/demoCards.ts` 与四个生成件桩 `demo-index.ts`/`demoMeta.ts`/`mediaManifest.ts`/`projMeta.ts`
(动效卡库、成片工程 public/ 素材清单、仓库音效库与 BGM 库)、`src/dnd.ts`(素材库 → 时间轨拖拽负载)、
`src/projectImport.ts`、`src/proj.d.ts`、`proj-stub/`、`demosrc`(断链)、`src/remotion/`(上游 Remotion
Studio/CLI 入口)、`remotion.config.ts`、`src/theme.ts`/`src/palettePresets.ts`/`src/panels/ThemePanel.tsx`
(主题配色,数据源是外部成片清单)、`src/i18n/ru/*.json`(动效卡库俄文词典)、`scripts/`(上游生成与对照
工具)、`public/`、`docs/*.png`、`README.md`/`GUIDE.md`、`package-lock.json`(上游锁)。

## 显著改造(Apache-2.0 第 4 条「modified files」声明)

1. **保留卡闭集**。注册表只留三张卡:`video-clip`(镜头)、`audio-clip`(配音 / 音乐)、
   `inkpress-caption`(字幕)。并入版的工程只承载章节工程翻译得出的片段;闭集由契约钉死。
2. **章节数据零浏览器持久化**。上游把整个工程自动保存进 `localStorage` 的单一全局键(不分项目、
   不分章,载入时先恢复存档,关页 / 切后台时立即落盘)。并入版整段去掉:工程只存在于内存,
   存盘一律经应用。浏览器存储的写入点只剩两处界面偏好——界面语言(切换时写)与面板尺寸
   (拖分隔条时写;上游是挂载即写)。
3. **无数据不开演示**。上游没有存档时回落演示工程。并入版 store 初始态没有工程(`project: null`),
   页面显示空态与说明(从画布的「后期制作」节点打开),不出现任何编辑面;没有本章上下文时一切
   编辑都是空操作。本地文件导入、按清单重导入、重置为演示三处入口去掉。
4. **闭集外的片段进不了工程(fail-closed)**。`addClip` 对未注册的卡空操作(含原型继承名);
   载入件(`setProject`)经 `assertLoadable`:结构不对、或含闭集外片段,整件拒收并报出片段 id,
   绝不静默丢掉承载不了的片段后半开。
5. **素材只来自本章**。素材库(tab:素材 / 动效 / 音效 / 主题)、成片工程 public/ 素材、仓库音效库与
   BGM 库、动效卡库与卡片预览视频、素材点击预览模式、素材库 → 时间轨的拖拽协议(`dnd.ts`)
   一律不带入。`LibraryPanel` 暂为空态面板,本章素材清单由后续阶段(宿主上下文管线)接入。
   媒体卡仍用上游的 `staticFile(file)`;换成章节素材绝对地址是后续阶段的必做项,本阶段未动。
6. **主题 / 配色系统、成片单元卡、外部成片工程链接**(`@proj`/`@demos` 别名、`proj-stub`)不带入:
   它们的数据源是外部成片工程的清单,并入后恒为桩。`ProjectData` 去掉 `themeId`/`themeColors`/`source`;
   clip 属性取值统一为 `cardProps(card, clip.props)`(= schema 缺省 + clip 覆盖)。
7. **上游 Remotion Studio / CLI 入口**(`src/remotion/`、`remotion.config.ts`)与 dev server 导出
   中间件不带入;并入的工作台合成不加进合成入口。(1130 复核:顶栏「导出成片」组件与
   「导出 JSON」下载按钮一并摘除——P0 过桥纪律,页面零裸 fetch、工程不经浏览器外发;
   对应的 9 个 export.* / exportJson 词条三语言表同步摘除。导出归 P4 双通道接线。)
8. **构建与产物命名**。Vite 8 + `@vitejs/plugin-react`,`base: "./"`;产物先落暂存目录,过断言后发布到
   `my_nodes/web/workbench/`(`index.html` + `assets/`)。脚本件后缀定为 `.mjs`:ComfyUI 的
   `GET /extensions` 把节点包网页目录下所有 `.js` 列为插件脚本,前端逐个动态 `import()`;
   产物若叫 `.js`,整个 bundle 会在宿主页启动时被当插件执行。`.mjs` 不在该 glob 内,
   引擎按 `text/javascript` 提供。
9. **播放器音量偏好持久化关闭**(`<Player initialVolume={1}>`)。上游没给 `initialVolume`,
   Remotion Player 会在用户改音量时写 `localStorage["remotion.volumePreference"]`。
10. **标题与可见文案**。页面标题、顶栏标志、界面词条里的来源名全部换掉;`localStorage` 键与上游的
    键不重名(`manying.workbench.*`),避免与同一来源下别的页面串档。
11. **依赖对齐**。Remotion 系 4.0.484 → 4.0.534(= 仓库钉版),React 19.2.7 → 19.3.0,
    Vite 6 → 8.3.2、`@vitejs/plugin-react` 4 → 6.1.1、TypeScript ~5.9 → 6.0.3(= 仓库工具链);
    不再依赖 `@remotion/google-fonts`、`@remotion/zod-types`、`zod`、`@remotion/motion-blur`、
    `@remotion/three`、`three`、`@react-three/fiber`、`@remotion/cli`。

## 构建与契约

- 依赖只装在本目录:`npm ci`(`package-lock.json` 锁定;依赖逐包与仓库已安装版相等,
  Remotion 系等于仓库钉版)。本目录**不是** pnpm workspace 成员,仓库根的 `pnpm install` 不会装到它;
  未装时仓库的 typecheck / vitest 会经上级目录的依赖树解析(版本相同),只有构建脚本坚持用本目录的依赖。
- 构建(`cwd = apps/workbench-shotcraft`):
  - `npm run build` — 前置断言 → `tsc --noEmit` → `vite build` 到 `.build-staging/` → 后置断言 →
    发布到 `apps/backend/comfyui/my_nodes/web/workbench/`,打印逐文件 sha256。产物入库,改了源码就重建并提交产物。
  - `npm run build:check` — 只构建与断言,入库产物与新鲜构建不一致即红。
  - `npm run build:repro` — 连续构建两遍,逐文件 sha256 必须一致。
- 契约测试(两件互补):
  - 静态面 `apps/backend/comfyui/my_nodes/web/workbench-build.test.mjs`
    (`node --test`,vitest 亦可跑):保留卡闭集、剔除项零残留、三条铁律的源码断言、入库产物、
    `my_nodes/` 零 `node_modules`、版本钉。
  - 行为面 `src/workbench.contract.test.tsx`(vitest + jsdom):初始空态、无上下文时编辑空操作、
    闭集外的卡进不了工程、运行期浏览器存储只写界面偏好键、编辑核。
- 产物目录不得叫 `dist`(仓库 `.gitignore` 忽略 `dist`),`my_nodes/` 下不得出现 `node_modules`
  (`sync_my_nodes` 整目录硬拷进引擎家)——两条各有契约测试,构建脚本另有一道前置断言。

## 留给后续阶段的口子(本阶段如实未做)

- 章节上下文的接入(`setProject` 是唯一入口)与本章素材清单;媒体卡 `staticFile(file)` 换章节素材绝对地址。
- 属性面板里变换 / 透明度 / 变速 / 增删轨等编辑控件尚未按「可译编辑闭集」禁用;媒体卡的文件路径字段仍是上游写法。
- (1130 复核已摘:顶栏「导出成片」/「导出 JSON」。导出成片在 P4 按双通道接线,页面侧届时只许 bridgeFetch。)
- 界面默认语言沿用上游(英文),是否随宿主语言待定。
