<div align="center">

<img src="./apps/frontend/assets/brand/manying-studio-icon.png" alt="漫影工作室" width="140" height="140" />

# 漫影工作室 · MYStudio

**本地优先的 AI 漫剧与短剧制作工作台**

从小说到成片，把剧本、分镜、素材、配音和剪辑放进同一条可追踪的工作流。

<p>
  <img src="https://img.shields.io/badge/license-AGPL--3.0-blue.svg" alt="License: AGPL-3.0" />
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey.svg" alt="Platform" />
  <img src="https://img.shields.io/badge/Electron-React%20%2B%20TypeScript-47848F.svg" alt="Electron" />
  <img src="https://img.shields.io/badge/AI-ComfyUI%20%7C%20MLX%20%7C%20Qwen%20%7C%20Krea2%20%7C%20MiniMax%20H3-ff6f00.svg" alt="AI" />
</p>

[文档中心](./docs/README.md) · [English](./docs/README.en.md) · [商业授权](./COMMERCIAL_LICENSE.md)

</div>

---

## 项目介绍

漫影工作室是一个面向 AI 漫剧、短剧和小说影视化创作的桌面生产工具，目标是把长文本改编、剧本整理、角色与场景资产、分镜生产、视频候选生成、本地剪辑合成和项目配置管理放在同一个可追踪的工作流中。

项目强调本地优先和创作过程可控：素材、项目数据和生成记录优先保存在用户本机；AI 生成结果以草稿、候选和可编辑数据的形式进入项目，而不是直接覆盖正式内容；本地视频渲染通过 Remotion 完成，FFmpeg/ffprobe 作为共享工具链承担素材预备与只读质检，便于在桌面端快速生成可预览、可复查、可继续编辑的片段和成片。

本地生成底座是应用内自管的 ComfyUI 引擎（Krea2 图像、MiniMax H3 视频、音乐等产线），与云端 AI 链路并行可选；生成结果经媒体资产面板回流项目。

### 核心定位

- 面向小说改编、AI 漫剧、短剧分镜和本地成片的统一工作台。
- 用结构化工作流承接从文本到视频的完整生产过程。
- 用自管 ComfyUI 引擎承载本地产线（Krea2 图像、MiniMax H3 视频、音乐），零改 ComfyUI 本体、全走官方扩展点，与云端 AI 链路并行。
- 用项目级存储管理原文、剧本、分镜、素材、候选视频和配置。
- 用 Remotion 渲染分镜候选与章节成片，FFmpeg/ffprobe 承担素材预备与质检探测。
- 用配置中心管理模型、供应商能力和不同任务的模型绑定。

### 生产链路

项目的核心链路是：

```text
风格与导演 -> 小说导入 -> 剧本生产阶段 -> 剧本资产管理 -> 分镜视频生成（ComfyUI 画布） -> 分镜面板 -> 视频工作台
```

这条链路适合分阶段推进：可以只做剧本和分镜，也可以继续绑定素材、逐镜生成分镜视频，再在视频工作台渲染完整章节成片。「分镜视频生成」「图像节点图」两个页签是 ComfyUI 节点画布，分镜图片可走本地产线（K2 图像 / H3 视频）或云端 AI。每个阶段都保留人工修订入口，便于在 AI 生成质量不稳定时继续保持创作者控制权。

### 架构特征

- 桌面端应用：基于 Electron 运行，适合管理本地素材、调用本机能力和输出文件。
- 前端工作台：使用 React 和 TypeScript 构建交互界面。
- 状态管理：使用 Zustand 管理项目工作流、素材、分镜、候选和配置状态。
- 本地生成底座：自管 ComfyUI 引擎（安装/更新/端口/插件策展全托管，引擎家驻用户数据目录）+ 自研 `my_nodes` 节点包，前端以 webview 嵌入引擎完整前端。
- 文件型存储：面向个人创作项目，减少数据库部署和后端维护成本。
- 视频渲染：Remotion `renderMedia` 渲染每镜分镜视频与章节成片；FFmpeg/ffprobe 作为共享工具链用于素材预备与只读 QC 校验，不承担正式合成。

### 设计目标

- 让小说、剧本、分镜、素材和视频候选之间有清晰的引用关系。
- 让 AI 输出可审查、可回退、可替换，而不是一次性黑盒生成。
- 让短剧生产需要的角色、场景、音色、字幕和镜头状态逐步结构化。
- 让普通用户可以按工作流顺序完成成片，高级用户可以进入更细的分镜、剪辑和配置环节。
- 让后续扩展到 TTS、字幕样式、多轨导出、Agent/Skill 编排时，不破坏当前项目数据。

## 内置艺术风格

内置 **60 种**美术风格，覆盖 2D 动画、3D 渲染、定格动画和真人影像，分镜生产时一键套用。

<table>
  <tr>
    <td align="center" width="25%"><img src="./apps/frontend/assets/studio-manuals/art_skills/2d_ghibli/images/1.png" width="180" /><br/><sub><b>2D自然手绘动画</b></sub></td>
    <td align="center" width="25%"><img src="./apps/frontend/assets/studio-manuals/art_skills/daojie_ink_guofeng/images/style_ref.png" width="180" /><br/><sub><b>水墨国风修仙</b></sub></td>
    <td align="center" width="25%"><img src="./apps/frontend/assets/studio-manuals/art_skills/3D_clay_stopmotion/images/1.png" width="180" /><br/><sub><b>定格动画黏土</b></sub></td>
    <td align="center" width="25%"><img src="./apps/frontend/assets/studio-manuals/art_skills/real_wuxia/images/1.png" width="180" /><br/><sub><b>真人复古武侠</b></sub></td>
  </tr>
</table>

👉 [查看全部 60 种艺术风格 →](docs/assets/art-styles.md)

## 当前入口

进入项目后打开左侧 `MY 工作流`：

1. `风格与导演` 维护艺术风格手册与导演手册，为生图与分镜提供基准。
2. `小说导入` 导入 `.txt/.md` 或粘贴正文。
3. `剧本生产阶段` 按章节单次生成剧本(含规划)，并产出审核报告。
4. `剧本资产管理` 从剧本提取角色、场景和道具，与资产库匹配，并运行导演计划补齐图片资产。
5. `分镜视频生成` 生成分镜计划，维护时长、对白、画面素材和角色音色；画布为 ComfyUI 节点图（章节环节链 + 分镜网格），逐镜出图后经 Remotion 渲染分镜视频。
6. `图像节点图` 以 ComfyUI 节点画布组织图片生成流程（K2 等本地产线工作流的宿主）；另有 `分镜面板` 页签以卡片网格总览全部分镜。
7. `视频工作台` 托管原生 Remotion Studio，由 `ChapterVideo` 渲染输出章节成片。

工作流之外，侧栏 `本地模型` 页面是全屏 ComfyUI 工作区：ComfyUI 画布（自管引擎完整前端，承载 K2 图像、H3 视频、音乐等本地产线工作流）、TTS 配音室与漫影生图表单（选主模型 + 提示词一键直出）。本地模型统一由 设置 → 本地配置 的 ComfyUI 引擎卡管理（「模型」页签即 `comfyui/models` 活清单）。

沉浸视图（「本地模型」与画布页签）无侧栏无头部，导航走全局悬浮球；「产物」页为产物中心（工作流产物 / 媒体库双区），侧栏另有「自媒体」发布台。

更多操作文档见 [文档中心](./docs/README.md)。本地 TTS 与 Python 配置见 [Python 与本地 TTS 配置](docs/settings/PYTHON_TTS_SETUP.md)，角色音色绑定见 [资产库音色分配](docs/assets/ASSET_AUDIO_ASSIGNMENT.md)，开发入口见 [开发者架构与代码入口](docs/engineering/DEVELOPER_ARCHITECTURE.md)，问题排查见 [常见故障排查](docs/engineering/TROUBLESHOOTING.md)。

## 本地生成底座（ComfyUI）

本地生成产线全面运行在自管 ComfyUI 引擎上：

- **引擎托管**：`设置 → 本地配置 → ComfyUI 引擎` 一站管理——引擎安装/启动/更新、端口（17xxx 动态分配）、插件台账（已装 / 可装 / 可更新）与存储目录；引擎本体与模型按需下载，不随安装包分发。
- **模型统一家**：全部本地模型住在 `comfyui/models/`，「模型」页签即活清单（按图片 / 视频 / 声音域分组），与 TTS、音效、视觉审核等本地能力共用一套权重。
- **自研节点包**：`my_nodes`（漫影提示词 / 参考 / 生成物 / 镜节点 / 环节节点 / 云端图）随仓库分发、运行时同步进引擎家；铁律 = 零改 ComfyUI 本体，全走官方扩展点。
- **画布复用**：「本地模型」页与 MY 工作流的「分镜视频生成」「图像节点图」页签共用同一 ComfyUI 画布；工作流库按域分类（`0_分镜 / 1_图片 / 2_视频 / 3_声音`，提示词参考资料在文档库）。
- 改采样参数前先查 [参数速查](docs/comfyui-kb/参数速查.md)；改 ComfyUI 相关功能前先读 [定制代码地图](docs/comfyui-kb/定制代码地图.md)。

## 许可证

本项目采用双重许可模式：

- 社区版默认使用 [GNU Affero General Public License v3.0](./LICENSE)（AGPL-3.0）发布。
- 如果你修改、分发本项目，或基于本项目向网络用户提供服务，需要遵守 AGPL-3.0 的源代码开放、版权声明保留等要求。
- 如果你希望将本项目集成到闭源商业产品、闭源 SaaS 服务或不公开修改内容的商业场景中，需要获取商业许可。

商业授权、闭源使用和企业支持说明见 [COMMERCIAL_LICENSE.md](./COMMERCIAL_LICENSE.md)。

## 最低系统要求

按使用模式分两档：

- **云端 AI 模式**：生图、生视频、LLM 走云端 API，Remotion 在本地渲染。无本地 GPU 要求，常规办公配置即可。
- **本地 AI 模式**：零 API 费用的本地模型推理（ComfyUI 本地生图生视频、TTS、音乐整曲、超分、视觉审核等），依赖本机 GPU，不同能力对内存的要求差异很大，以设置页各区块的就绪胶囊判定为准。ComfyUI 引擎本体与本地模型均按需显式下载，不随安装包分发。

### macOS（Apple Silicon）

| 项目 | 基础运行（云端 AI） | 本地 AI 推荐 |
|------|---------|---------|
| 芯片 | **Apple Silicon M1** | M2 Pro / M3 / M4 及以上 |
| 系统 | macOS 13 Ventura | macOS 14 Sonoma+ |
| 统一内存 | 16 GB | 32 GB 起；本地音乐整曲现行为 ComfyUI 画布 YuE2 工作流（旧 Music3 bf16 已于 09-20 退役——历史要求 **48 GB 以上**、硬门禁 44 GB，数字留档；内存不足时可改用轻量 MusicGen 本地 BGM） |
| 磁盘 | 20 GB 可用空间 | 50 GB+ SSD，另按需为本地模型预留（ComfyUI 生图大件数十 GB 级，均显式下载；音乐权重约 28.5 GB 为已退役 Music3 的历史数字，现行音乐线 YuE2 权重同样按需下载） |

> ⚠️ **不支持 Intel 芯片的 Mac**（无 MLX GPU 加速）。本地音乐整曲、视觉审核（VLM）等能力基于 MLX，仅 Apple Silicon 可用。

### Windows

| 项目 | 基础运行（云端 AI） | 本地 AI |
|------|---------|---------|
| 系统 | Windows 10 64 位 | Windows 11 |
| 显卡 | 无要求 | 本地 TTS 需 **NVIDIA 独立显卡**（CUDA 版 PyTorch，8 GB 显存起）；基于 MLX 的能力（本地音乐整曲、VLM 等）在 Windows 不可用 |
| 内存 | 16 GB | 32 GB+ |
| 磁盘 | 20 GB 可用空间 | 50 GB+ SSD |

### 通用

- Node.js >= 22.12.0（Electron 44 硬约束；CI 用 Node 22）
- Python 3.12（首次使用本地 TTS 前，在设置里手动配置到用户数据目录）

## 开发环境配置

### 前置要求

- Node.js >= 22.12.0（Electron 44 硬约束；CI 用 Node 22）
- macOS (Apple Silicon) / Windows 10+ (NVIDIA GPU) / Linux x86_64

### 一键配置

**macOS / Linux：**

```bash
git clone https://github.com/xinzhuzi/MYStudio.git
cd MYStudio
bash apps/build/packaging/setup.sh
```

**Windows（PowerShell）：**

```powershell
git clone https://github.com/xinzhuzi/MYStudio.git
cd MYStudio
powershell -ExecutionPolicy Bypass -File apps\build\packaging\setup-win.ps1
```

脚本只安装 Node.js 依赖（已装则跳过；经 corepack pnpm 安装，对齐 CI——`apps/patches` 补丁仅对 pnpm 生效）；Python runtime 延迟安装、不写入后端源码目录——首次使用本地 TTS / ComfyUI 引擎前，在 `设置 → 本地配置 → Python 运行环境` 点击「开始配置」。

### 启动

```bash
cd apps && npm run dev
```

**开发态 ComfyUI 引擎**：引擎家解析顺序为 `MYSTUDIO_COMFYUI_HOME` 环境变量 → 应用用户数据目录（`…/漫影工作室/comfyui`）→ 纯开发兜底 `~/.manying-dev`。`my_nodes` 自研节点包在每次引擎启动时自动从仓库 `apps/backend/comfyui/my_nodes/` 同步进引擎家——改完重启引擎即生效；安装版则须重新打包（引擎 spawn 用 Resources 覆写引擎家）。

### 质量门禁与测试

所有命令从 `apps/` 执行：

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint（0 警告门禁）
npm run test        # Vitest 全量
npm run test:all    # 统一质量门禁：typecheck+lint+Vitest+smoke，macOS 再跑 build:mac 全链
```

> **Windows 本地测试现状**：`typecheck` / `lint` 在 Windows 上通过；全量 Vitest 仍有部分用例失败，主因是测试代码对 POSIX 路径分隔符和换行的硬编码假设、依赖系统 `sqlite3` CLI、以及 symlink 权限限制。CI 仅在 `ubuntu-latest` 运行质量门禁，不覆盖这些失败。Windows 上建议用
> `npx vitest run --config frontend/config/vite.config.ts --no-file-parallelism` 串行执行，可避开并行 worker 间的状态污染（并行模式下会有约 95 个 hydration 断言假失败）。运行与打包不受影响。

后端测试（系统 `python3`，从 `apps/` 执行）：

```bash
PYTHONPATH=backend python3 -m unittest discover -s backend/tests          # TTS/生图等 sidecar 域
PYTHONPATH=backend python3 -m pytest backend/comfyui/tests              # ComfyUI 引擎层（bridge/manifest/execute 等）
```

### 打包

```bash
# macOS（标准入口：构建 → 覆盖安装 → installed smoke → 关闭应用，一条链跑完）
cd apps && npm run build:mac
# Windows
cd apps && npm run build:win
# Linux（electron-builder 暂未配置 Linux target）
cd apps && npm run build:linux
```

桌面打包必须从 `apps/` 执行。`npm run build:mac` 会经由 `build-mac.sh` 完成固定 bundle
校验、构建、覆盖安装、installed smoke 和关闭应用（并发打包链互斥等待，install-and-smoke
失败会自动整链重试一次）；正常打包不会每次重新 bundle。Remotion
版本或 composition 变化后，先执行 `cd apps && npm run remotion:bundle` 和
`cd apps && npm run remotion:versions`，再运行目标打包命令。完整流程见
[打包、安装与 Smoke 测试](docs/engineering/PACKAGING_AND_SMOKE_TESTING.md)。

**CI 自动化**（`.github/workflows/build.yml`）：push / PR 自动跑 `corepack pnpm install --frozen-lockfile` + `npm run test:all`（typecheck + lint + Vitest + smoke）+ `electron-vite build`；推 `vX.Y.Z` 标签触发 macOS ARM64 与 Windows x64 全链打包并挂 GitHub Release（dmg / zip / setup.exe）。
