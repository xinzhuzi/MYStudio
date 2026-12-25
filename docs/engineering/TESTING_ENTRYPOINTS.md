# 测试与验证入口总目录(TESTING_ENTRYPOINTS)

> **真源声明**:命令序列的唯一副本住在 `apps/package.json`(npm scripts)与各编排脚本内;本文档只做「改动类型 → 必跑入口」的指认与路由,**不复制命令字面量**。若本文与真源有出入,以真源为准并回来修本表(对拍口径见文末)。CI 链路真源 = `.github/workflows/build.yml`(quality job 逐 push/PR 跑 `npm run test:all`)。
>
> 所有 npm 入口从 `apps/` 执行;全部报告落 `apps/output/automation/`(JSON,旧报告自动归档)。

## 指认表:改了什么 → 必跑什么

| 改动类型 | 必跑入口(npm 别名 / 工具) | 证据标准 | 真源指针 |
|---|---|---|---|
| 前端 TS/TSX(组件 / store / lib / electron) | 收官全量:`npm run test:all`;快反馈腿(咨询性,不拦门):`npm run test:related -- <改动文件>` **⚠ 必须带改动文件参数**——别名经 [`related-tests.mjs`](../../apps/build/scripts/related-tests.mjs) 转发:裸跑、路径不存在、零相关测试一律非零退出(不会假绿);路径用 apps 相对或仓库相对均可 | exit 0 + quality-gate-report.json | [`package.json`](../../apps/package.json) `test:all`/`test:related` · [`run-quality-gate.mjs`](../../apps/build/scripts/run-quality-gate.mjs) |
| 自媒体前端(panels / stores / lib / ipc 的 self-media、product、template 域) | 定向腿(咨询性快查,不拦门):在 `apps/` 下 `npx vitest run --config frontend/config/vite.config.ts <self-media 相关路径>`(= `package.json` `test` 脚本加路径过滤;常用路径集:`components/panels/self-media lib/self-media stores/self-media stores/product stores/template electron/ipc/self-media electron/ipc/product electron/aitoearn/task-runtime.test.ts electron/main/main-ipc-contract.test.ts electron/preload/preload-surface.test.ts electron/storage/products-sqlite.test.ts lib/product`);UI 门禁:`node build/scripts/design-lint.mjs`(apps 下执行;仓库根即 `node apps/build/scripts/design-lint.mjs`;exit 0 过门,既有 warn 不拦) | exit 0 + 定向用例全绿;design-lint 0 错 | [`package.json`](../../apps/package.json) `test` · [`frontend/config/vite.config.ts`](../../apps/frontend/config/vite.config.ts) · [`design-lint.mjs`](../../apps/build/scripts/design-lint.mjs) |
| 存盘层探路径 / 读窗口 / 保存日志(`frontend/electron/storage/` 下的 `studio-workflow-path-probe.ts`、`studio-workflow-read-window.ts`、`studio-workflow-save-journal.ts`;1226 起 Windows 的 NTFS 也走三条快路径) | 前端那一行之外另有一腿(**拦门**):**在真 Windows 上**跑 `npx vitest run --config frontend/config/vite.config.ts frontend/electron/storage/studio-workflow-ntfs.test.ts`——该文件有四条只在 Windows 上跑的用例(三条走真保存服务、一条拿目录联接试段尾复查;都是真 NTFS),CI 的 vitest 在 ubuntu 上跑、够不着。**发版流水线里由 Windows 打包作业代跑**(`build.yml` 的 `build-win`:装完依赖、打包之前单跑这一个文件,红了拦下发布),漏跑的提交发不出去;平时改动后不用等发版,做法:改动件 `scp` 到 Windows 仓库同路径,带 `--reporter=json` 出报告,用完 `git checkout -- <件>` 还原、新件删除 | Windows 上的报告 JSON:该文件 0 红、0 跳过(有跳过=不是在 Windows 上跑的) | [`studio-workflow-ntfs.test.ts`](../../apps/frontend/electron/storage/studio-workflow-ntfs.test.ts) · [`studio-workflow-path-probe.ts`](../../apps/frontend/electron/storage/studio-workflow-path-probe.ts) 头注释 |
| Python 六域(engines / my_nodes / chapter_video / build_scripts / backend unittest / trellis) | `npm run test:py`(单域排障:`--domain <name>`) | exit 0 + python-tests-report.json(六域齐全) | [`package.json`](../../apps/package.json) `test:py` · [`run-python-tests.mjs`](../../apps/build/scripts/run-python-tests.mjs) |
| 工作流 JSON(道劫三件生产件 `qi21-道劫-t2i` / `qi21-道劫-i2i` / `qi21-edit`;真源=仓库 JSON 本体,原生成器已删除) | `npm run test:workflow`(四段:①生成器重跑——当前无活跃生成器,退役件显式 SKIP;②契约 pytest——**段 2 含全库布局机器门 `test_workflow_layout_gate.py`**(互遮/出组框/贴边恒 0+间距对基线只降不升,默认轻量档,1126 布局整治役挂入);③布局棘轮——三件工作树相对 HEAD 有改动时本段 SKIP;④落位审计——仅 darwin);**改共享工作流或跑任何生成器前必须先过 preflight_gate(见下纪律)** | exit 0 + workflow-gate-report.json;三件生产 JSON 零意外改动 | [`package.json`](../../apps/package.json) `test:workflow` · [`workflow_gate.py`](../../apps/build/scripts/workflow_gate.py) |
| H3 发车模板(`frontend/lib/comfyui/h3/templates/*.api.json` 等)及其画布源件(`1_漫影自研/单镜.json`、`一镜到底-分段.json` 等) | 模板同步门 `test_workflow_template_sync.py`:**已挂 `npm run test` 的 `pretest` 钩子**,跑 `npm run test` / `test:all` 时自动先执行;单跑:`cd apps && python3 -m pytest backend/comfyui/tests/test_workflow_template_sync.py -q` | exit 0(模板与源件语义指纹一致;有生成器的对用重放字节比对) | [`package.json`](../../apps/package.json) `pretest` · [`test_workflow_template_sync.py`](../../apps/backend/comfyui/tests/test_workflow_template_sync.py) |
| 打包 / 覆盖安装 | 打包唯一入口 = `build-mac.sh`(AGENTS.md 铁律,不得绕过);装机独立复核:`npm run verify:installed` | exit 0 + verify-installed-report.json(两向 asar 哈希相等) | [`package.json`](../../apps/package.json) `verify:installed` · [`verify-installed.mjs`](../../apps/build/packaging/verify-installed.mjs) |
| 引擎运维(ComfyUI 引擎 / keeper / sidecar 状态排查) | `npm run doctor:engine`(四段全只读;引擎 down = 合法态不判红) | 退出码 0 = 健康/合法 down;仅 token mismatch / 双引擎并存 = 1;engine-doctor-report.json | [`package.json`](../../apps/package.json) `doctor:engine` · [`engine_doctor.py`](../../apps/build/scripts/engine_doctor.py) |
| 卫生域(七项只读 lint) | `npm run hygiene`(已挂 test:all 段;任一项红即红):脚本命名 `scripts-hygiene` / 台账核账 `docs-freshness` / 文件尺寸 `file-size`(豁免登记 `file-size-gate-exemptions.json`)/ 工作流图 lint `workflow-graph-lint`(范围=`1_图片/QwenImage2.1/`)/ 文档链接·命令·路径审计 `docs-current-audit`(仅 darwin)/ 前端分层与可达性 `arch-layer-gate`(基线 `arch-layer-gate-baseline.json`)/ 架构文档版本号 `docs-version`;单项脚本命名 lint:`npm run lint:scripts` | exit 0 + hygiene-gate-report.json | [`package.json`](../../apps/package.json) `hygiene`/`lint:scripts` · [`hygiene_gate.py`](../../apps/build/scripts/hygiene_gate.py) |
| 编辑共享真源前(并行协作) | `python3 apps/build/scripts/preflight_gate.py <paths>`(工具,不走 npm;跑生成器前加 `--regen`) | GREEN(exit 0)才动手;静默窗红须查证写入者后再 `--force`(记档) | [`preflight_gate.py`](../../apps/build/scripts/preflight_gate.py) · 报告 preflight-report.json |
| 提交收官 | `bash apps/build/scripts/commit_gate.sh -m "<信息>" -- <pathspec>`(工具,不走 npm;**必须 bash 直跑**——脚本用进程替换 `<(…)` 对账,用 `sh` 跑会报语法错误) | 双向对账绿 + 提交后再核 + `git show HEAD --stat` 自动抽验 | [`commit_gate.sh`](../../apps/build/scripts/commit_gate.sh) |

## preflight_gate 使用时机纪律(强制)

**AI 编辑共享真源、或跑工作流生成器之前,必须先过 `preflight_gate`**(三段只读:存在性 / mtime 静默窗 30min / git 脏态),GREEN 才动手:

- **共享真源**(非穷举,判据=多会话/多脚本共同依赖的入口与配置):`apps/package.json`、`run-quality-gate.mjs`、`run-python-tests.mjs`、`requirements-ci.txt`、CI yaml、搜索 SOP(真源 `.claude/knowledge/search-sop.md`)、**工作流库与蓝图夹**(`apps/backend/comfyui/workflows/`、`apps/backend/comfyui/my_nodes/subgraphs/`——布局整治役与钉死面多会话共写,1126 布局整治役补注)等。
- **跑生成器前**:加 `--regen`——生成器会覆写目标 JSON;若目标含画布手调,先备份对账再动手。
- 静默窗红灯 ≠ 一票否决:先查证写入者(`git log`/`git status` 对齐 mtime 与提交时刻);确认是已落定提交的编辑残留后方可 `--force` 越过,forced=true 进报告,如实记档。

## 聚合门 test:all 内部构成(指认,不复制)

`npm run test:all`(= run-quality-gate.mjs,fail-fast,报告 quality-gate-report.json)按序聚合:focused-tests → typecheck → lint → **python-tests**(`test:py`)→ **hygiene** → 全量 vitest(`test`)→ smoke:aitoearn-upgrade →(仅 darwin)build:mac → smoke:desktop。阶段顺序与 skip 惯例以 `run-quality-gate.mjs` 的 `--plan` 输出为准。`npm run test` 段会先触发 `pretest`(模板同步门)。独立细粒度入口(`test:workflow` / `verify:installed` / `doctor:engine` / `test:related`(必须带文件参数) / `commit_gate.sh` / `preflight_gate.py`)不进门禁,原因与边界见各自脚本头部注释。

## 对拍口径(本文档的维护纪律)

本表每一行入口名必须与 `apps/package.json` 的 scripts 实际键逐一对拍;卫生域七项名与 `hygiene_gate.py` 的 `build_checks()` 对拍;工具行(preflight_gate / commit_gate.sh)对拍脚本文件存在性。任何 npm 别名增删改,须同步修本表——CI 与 AI 以本表为路由入口,漂移即事故。
