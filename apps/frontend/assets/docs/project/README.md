# 漫影工作室 · 项目文件夹

这是漫影工作室的**项目数据总目录**：应用状态与您的创作内容都在这里。

> **本文件由应用自动管理**：创建项目时写入，每次保存时做 md5 校验，
> 缺失或被改动都会自动用应用内置模板覆盖修复。请勿手改。

## 先读这里

- 目录多为**懒创建**：新建项目时不会出现下面所有目录，每个目录随对应
  功能首次使用而出现——缺少某个目录只说明还没用到该功能，不是异常。
- 应用状态（可由应用重建/迁移）与创作内容（您的数据）分开存放：`store/`
  是应用状态与应用托管的资产库（`store/assets/` 内是您入库的资产文件，属
  创作内容，应用不可重建），其余目录是创作内容、**插件工作区**与备份。
- 渲染/视频链路由三个插件承担，各占一个专属目录：**Remotion**（合成渲染，
  `remotion/`）、**video-use**（逐镜视频生成，`video-use/`）、**HyperFrames**
  （特效 overlay，`hyperframes/`）。

## 目录总览

| 目录 | 类别 | 作用 |
|---|---|---|
| `store/` | 应用状态 | 全部应用数据：各域 store（剧本/配音/角色/场景/道具/媒体/剪辑/导演等单文件 JSON）+ 工作流主数据分片目录 `store/studio-workflow/`（章节/分镜/任务，详见其内部 README.md）+ `store/assets/` 资产文件库（创作内容，应用托管）；App 内生成的剧本草稿/导演计划/分镜表保存在 `store/studio-workflow/`；两台机器各有一份项目库，互不同步 |
| `novel/` | 创作内容 | 小说域：`chapters/<章节ID>.md` 章节正文文件（**小说正文唯一真源**，保存时写回同一份文件）；`drama/` 漫剧剧本库（`chapter-NNN_漫剧.md`，章节驾驶舱读取，「剧本生产」页在本章没有 App 内草稿时只读展示）；`drama-repaired/` 剧本修复稿；`source-memory/` 原著记忆库（MEMORY.md 常驻层 + 档案检索索引） |
| `store/assets/` | 创作内容（应用托管） | 资产文件库：角色/场景/道具参考图等入库资产文件（1016 起住 `store/` 内） |
| `remotion/` | 插件工作区 | **Remotion 渲染插件**的专属目录：章节 manifest、渲染任务、证据与成片输出（audio/ chapters/ outputs/ jobs/ evidence/） |
| `video-use/` | 插件工作区 | **video-use 视频生成插件**的审修工件：每章每修订一目录（`<章节>/r<修订>/`） |
| `hyperframes/` | 插件工作区 | **HyperFrames 特效插件**的独立工作区：每章每修订一目录，存放 overlay 工件（`hyperframes-request/-overlay/-artifact`）；08-18 前曾寄居 video-use 修订目录，已迁移 |
| `workflow-images/` | 创作内容 | 生图工作流产出：分镜图/资产图，按工作流与章节组织，含 approved-revisions 晋级版本 |
| `continuity-bibles/` | 创作内容 | 章节视觉连续性圣经：锁定章节内角色/场景的视觉基准 |
| `backups/` | 备份 | **项目备份统一目录**（详见其内部 README.md）：continuity/ 章节连续性快照、storyboard-flow/ 分镜流快照、visual-continuity/ 分镜晋升整库快照、store/ store 手术备份与分片回收（`shard-trash/`）、remotion/ 与 video-use/ 工作区文件备份、legacy-pipeline/ 旧试点管线归档 |
| `scripts/` | 维护 | 项目侧维护脚本（个人资产，不入应用包） |

## 其他说明

- `store/` 内部结构详见 `store/studio-workflow/README.md`（工作流分片目录自述）。
- 根目录的历史手术备份（`*.bak-*`）与快照确认稳定后可手动清理，不影响数据。
- 项目位置由应用的项目注册表管理；整目录拷贝即可完成项目搬迁或备份。
