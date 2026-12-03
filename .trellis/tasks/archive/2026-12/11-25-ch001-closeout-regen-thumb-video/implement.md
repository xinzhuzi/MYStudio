# 执行计划:道劫 ch-001 分镜收尾老账四件(1125)

## 执行指引(怎么往下走)

**执行由用户自己启动。** 本档写到这里为止没有动过任何产品代码、没有跑过 `task.py start`、没有提交。

### 执行顺序与对应的流程步骤(照 `.trellis/workflow.md`)

| 步 | 做什么 | 流程步骤 | 谁来做 | 前置 |
|---|---|---|---|---|
| 1 | 用户审阅本任务的四份文档,明确批准 | 1.4 审查门 | 用户 | — |
| 2 | `python3 ./.trellis/scripts/task.py start 11-25-ch001-closeout-regen-thumb-video` | 1.4 激活 | 用户(或用户明确授权的会话) | 步 1 |
| 3 | 实现:Task 0 → Task 4(四块代码)→ Task 5(回归与对账) | 2.1 实现 | `trellis channel spawn --agent implement` | 步 2 |
| 4 | 检查:独立检查员按六道门跑,问题修到通过 | 2.2 质量检查 | `trellis channel spawn --agent check` | 步 3 |
| 5 | 用户明确说「打包」才做:覆盖安装 + Task 6 实弹 | 2.2 的 Target Acceptance | 用户令 + `apps/build/packaging/build-mac.sh` | 步 4 |
| 6 | Task 7(参考节点对齐)、Task 8(引擎副本清理)、Task 9(B 腿登记核对) | 2.1 / 2.2 | 主会话跑脚本;Task 8 删除前要用户过目清单 | Task 6 之后做 Task 8;Task 7 等 App 关闭且改图的会话收笔 |
| 7 | Task 10(视频段发车):门检 → 试发 S08 → 用户验收 → 批量 → 核对 | 2.1 / 2.2 | 用户在 App 里点;主会话跑门检与核对脚本 | 四道发车门全过(首帧要用户点头) |
| 8 | 沉淀规范:判断有没有要写回 `.trellis/spec/` 的 | 3.3 | 主会话,`trellis-update-spec` | 步 4 |
| 9 | 提交:提交计划先给用户确认,再按路径提交 | 3.4 | 主会话,`commit_gate.sh` | 步 4、8 |
| 10 | 归档与记日志 | 3.5 | 用户同意后 `/trellis:finish-work`;本仓归档命令带 `--skip-branch-validation`(直发 main,没有 PR) | 步 9 |

检查时发现方案本身有问题(例如实测与 `design.md` 对不上):按流程 2.3 回到 Phase 1 改文档、重新交用户批准,不要边改边猜。

### 派发子代理时要知道的

- 项目在 ZCode 平台走 **channel 派发**(Phase 2 默认),不用原生子代理;子代理同时最多 2 个(用户令)。
- 每份派发提示词的第一行写 `Active task: .trellis/tasks/archive/2026-12/11-25-ch001-closeout-regen-thumb-video`(以 `python3 ./.trellis/scripts/task.py current --source` 的输出为准)。
- 子代理身份按项目里的定义:`.trellis/agents/implement.md`(实现员,禁止 `git commit`/`push`/`merge`)、`.trellis/agents/check.md`(检查员,只跑「按改动类型该跑的入口」,六道门按序,报告用固定格式)。
- 派发必须走仓库规定的入口,不能直接敲 `trellis`/`tl`(AGENTS.md「Trellis channel 聊天列表隔离」):

```bash
cd /Users/zhengbingjin/Project/Github/MYStudio
TASK=.trellis/tasks/archive/2026-12/11-25-ch001-closeout-regen-thumb-video
B=$(mktemp -d)    # 简报放仓库外,用完删

trellis channel create impl-ch001-closeout --task "$TASK" --by main --ephemeral
python3 /Users/zhengbingjin/Project/Github/MYStudio/Library/ai/fix-codex-channel-sidebar.py -- channel spawn impl-ch001-closeout \
  --agent implement --as implement \
  --jsonl "$TASK/implement.jsonl" \
  --file "$TASK/prd.md" --file "$TASK/design.md" --file "$TASK/implement.md" \
  --cwd "$PWD" --timeout 60m
# 简报正文见下方「实现员简报」;写进 $B/implement-brief.md 后:
trellis channel send impl-ch001-closeout --as main --to implement --text-file "$B/implement-brief.md"
trellis channel wait impl-ch001-closeout --as main --kind done --from implement --timeout 60m
trellis channel messages impl-ch001-closeout --raw --from implement --last 40
```

检查员同款:频道名 `cr-ch001-closeout`,`--agent check --as check --jsonl "$TASK/check.jsonl"`,`--timeout 30m`。

**实现员简报(逐字可用,首行必须是 Active task):**

```
Active task: .trellis/tasks/archive/2026-12/11-25-ch001-closeout-regen-thumb-video
目标:按 implement.md 的 Task 0–5 完成四块代码改动(单姿裁切判据、丢槽即拒发、磁贴预览名单源、同名参考上传覆盖与读回校验)及它们的测试,并完成 Task 5 的回归与对账。
可改范围(白名单,其它文件一律不动):
  apps/frontend/components/panels/studio/image-workflow/storyboard-slot-crop.ts
  apps/frontend/components/panels/studio/image-workflow/run-image-workflow-node-generation.ts
  apps/frontend/components/panels/studio/image-workflow/storyboard-canonical-context.ts
  apps/frontend/components/panels/studio/image-workflow/storyboard-canonical-context.test.ts
  apps/frontend/components/panels/studio/image-workflow/run-image-workflow-node-generation.test.ts
  apps/frontend/lib/studio/asset-image-kind.ts
  apps/frontend/lib/studio/asset-image-kind.test.ts
  apps/frontend/lib/comfyui/storyboard/storyboard-overview-comfy.ts
  apps/frontend/components/panels/comfyui/comfy-canvas/stage-payload-map.ts
  apps/frontend/components/panels/comfyui/comfy-canvas/stage-payload-map.test.ts
  apps/backend/comfyui/uploads.py
  apps/backend/comfyui/tests/test_uploads.py
  .trellis/tasks/archive/2026-12/11-25-ch001-closeout-regen-thumb-video/research/slot_crop_replica.py(只允许在「实现与复刻件对不上、以源码为准」时修它,并在报告里说明)
禁止:git commit / push / merge / stash;打包;部署;写项目存盘(/Users/zhengbingjin/Project/IP/MA 下一律只读);写资产库;动引擎;改任何工作流 JSON;顺手重构;新建 worktree。
先做:Task 0 的开工检查(freshness、preflight、impact、git status)——任何一项红灯先回频道报告,不要自己越过去。
验证命令与预期:见每个 Task 的步骤;实现员至少跑完 Task 5 的 Step 1–4 与 4b。六道门全量收官(test:all)留给主会话。
完成时按 .trellis/agents/implement.md 的报告格式回频道:改了哪些文件、每个 Task 的 RED/GREEN 实际输出、与 design.md 有出入的地方、没做的事和原因。
```

### 执行时要用的技能、spec 与工具

- 技能(项目里自己改造的那份,用 Read 读,不用 Skill 工具加载同名全局技能):动手前 `trellis-before-dev`;写完 `trellis-check`;沉淀 `trellis-update-spec`。
- spec:`implement.jsonl`、`check.jsonl` 里列了清单(ComfyUI 集成契约、前后端质量规范、验证循环、实现计划纪律、代码复用、跨层)。
- 改任何函数之前先跑 GitNexus 影响面(MCP `impact` 或 CLI),以当时结果为准;提交之前跑 `detect_changes({scope:"all"})`。
- 实弹与运维步骤要用到的工具:引擎 HTTP(Python 里 `build_opener(ProxyHandler({}))` 绕本机代理)、Windows SSH(`zbj@192.168.0.101`,中文路径走带 UTF-8 BOM 的 `.ps1`)、`ffprobe`、`sips`、`sqlite3`。

### 验收对照(每条验收标准对应的验证)

| 验收 | 在哪个 Task 验证 |
|---|---|
| AC1(复刻脚本自检与 19 镜表) | Task 0(修前对照)、Task 5(修后对账) |
| AC2(判据的单测) | Task 1 |
| AC3(参考节点对齐 19/19) | Task 7 |
| AC4(拒发的单测) | Task 2 |
| AC5(磁贴名单测 + 全仓搜索) | Task 3、Task 5 |
| AC6(上传的 pytest) | Task 4 |
| AC7(引擎实弹同名覆盖) | Task 4 |
| AC8(副本清理前后数量) | Task 8 |
| AC9(B 腿 14 条测试 + 登记) | Task 9 |
| AC10(发车门检查) | Task 10 |
| AC11(试发镜规格) | Task 10 |
| AC12(批量后 19/19) | Task 10 |
| AC13(App 内实弹,人眼项归用户) | Task 6 |

---

# 实现计划正文

**Goal:** 让 App 内重出不丢参考、不悄悄弃用手写提示词;画布分镜磁贴显示当前定稿;独孤背面单格入库并对齐 5 个背身镜;清掉引擎旧副本;B 腿修复登记在册;第一章视频段按门发车。

**Architecture:** 事实源是 `design.md` §3 的六处设计。前端两块各自独立(裁切/拒发在 `image-workflow/`,磁贴名在 `comfy-canvas/` + `lib/comfyui/storyboard/`),后端一块在 sidecar 的 `uploads.py`;一次性数据与运维各有独立脚本,互不依赖代码改动的只有 Task 9 与 Task 10。

**Tech Stack:** TypeScript + React + Zustand(前端,vitest + jsdom);Python 3.12+(sidecar,pytest);ComfyUI 0.46.2(引擎);SQLite(资产库);PowerShell 5.1(Windows 侧脚本,带 UTF-8 BOM)。

## Global Constraints

- 路径限定提交,不吞并行会话的暂存;不 `git push`、不 `reset --hard`、不 `clean`;不建 worktree。
- App 在运行时不写项目存盘(`/Users/zhengbingjin/Project/IP/MA`)与资产库。
- 别的会话在途的文件不碰;本任务只改 File Map 里的文件。
- 引擎、插件、工作流 JSON 零改动。
- 视觉与验收的判定权在用户;我方只报读数。
- 改共享文件前先过 `preflight_gate`;改函数前先跑 `impact`。
- 子代理同时最多 2 个。
- 不可逆动作(删引擎文件)先列清单给用户过目。
- 命令里出现 `$L/…` 的,先在同一个 shell 里执行 `L=$(mktemp -d)`(仓库外的临时日志目录);每一步都先读命令自己的退出码,再看日志尾巴,不让管道把退出码吞掉。
- 标了 RED 的步骤里 `exit=1` 是预期的(测试因目标行为还没有而失败);标了 GREEN 的步骤必须 `exit=0`。

## File Map

### Create(本任务要新建的文件;路径不加反引号是有意的——`task.py analyze` 会把带反引号而不在盘上的路径判成缺失)

- 新建 apps/build/scripts/campaigns/ch001_refnode_align_1125.py:参考节点对齐脚本(取图、入库、改节点、核对),Task 7 用。
- 新建 apps/build/scripts/campaigns/engine_input_numbered_cleanup_1125.py:引擎带序号副本的列清单与删除,Task 8 用。
- 新建 apps/build/scripts/campaigns/ch001_video_gate_1125.py:视频发车门检查(只读),Task 10 用。
- 新建 apps/build/scripts/campaigns/ch001_video_postcheck_1125.py:视频产物规格核对(只读),Task 10 用。

### Modify

- `apps/frontend/components/panels/studio/image-workflow/storyboard-slot-crop.ts`:单姿裁切判据(R1)。
- `apps/frontend/lib/studio/asset-image-kind.ts`:新增 `isSinglePoseAssetImageName`(R1)。
- `apps/frontend/components/panels/studio/image-workflow/run-image-workflow-node-generation.ts`:丢槽即拒发、删重排分支(R3)、调用点带图名(R1)。
- `apps/frontend/components/panels/studio/image-workflow/storyboard-canonical-context.ts`:去掉 `dropSlotIndexes` 入参与重编号块(R3)。
- `apps/frontend/components/panels/studio/image-workflow/storyboard-canonical-context.test.ts`:判据新用例(R1)。
- `apps/frontend/components/panels/studio/image-workflow/run-image-workflow-node-generation.test.ts`:三条旧用例改写 + 两条新用例(R3)。
- `apps/frontend/lib/studio/asset-image-kind.test.ts`:新函数的用例(R1)。
- `apps/frontend/lib/comfyui/storyboard/storyboard-overview-comfy.ts`:新增 `shotPreviewNameForId`(R4)。
- `apps/frontend/components/panels/comfyui/comfy-canvas/stage-payload-map.ts`:磁贴预览名改用同源函数(R4)。
- `apps/frontend/components/panels/comfyui/comfy-canvas/stage-payload-map.test.ts`:同源断言(R4)。
- `apps/backend/comfyui/uploads.py`:表单覆盖字段 + 读回校验(R5)。
- `apps/backend/comfyui/tests/test_uploads.py`:三条新用例(R5)。
- `.trellis/tasks/archive/2026-12/11-25-ch001-closeout-regen-thumb-video/research/slot_crop_replica.py`:只在「实现与复刻件对不上、以源码为准」时修。

### Verify Only

- `apps/frontend/components/panels/studio/image-workflow/storyboard-batch-protocols.ts`、`use-storyboard-batch-generation.ts`:确认拒发在批量里三次快败后进汇总(不改)。
- `apps/backend/image_gen/server.py:1048-1061`、`:1591-1592`:确认路由靠统一兜底回 400(不改)。
- `apps/frontend/lib/comfyui/comfy/comfy-sidecar-bridge.ts:961-977`:确认非 2xx 走 catch 回 `null`(不改)。
- `apps/backend/comfyui/execute.py:115-148`:确认视频发车通道不受影响(不改)。
- `apps/frontend/electron/storage/studio-assets-storage.ts:267-375`:Task 7 脚本照抄的对象(不改)。
- `apps/frontend/components/panels/studio/image-workflow/storyboard-asset-references.ts:219-239`:确认末位追加不改自动挑选(不改)。
- `/Users/zhengbingjin/Project/IP/MA/store/assets/assets.db`、`…/store/studio-workflow/chapters/chapter-001/image-workflows-*.json`:Task 7 的写入目标(脚本带备份与读回断言)。

---

### Task 0:开工检查

Covers: —

**Files:**
- Verify: 本任务的 prd.md、design.md、implement.md、grill-ledger.md、research/evidence-1125.md,GitNexus 索引,工作树

**Interfaces:** 无

日志目录(下面每一步都把完整输出落到这里,退出码单独读,不靠管道尾巴):

```bash
cd /Users/zhengbingjin/Project/Github/MYStudio && L=$(mktemp -d) && echo "$L"
```

- [x] Step 1: 文档自检。
  - 〔1203 归档补勾〕当时读数记在下方「执行检查点 Pre-change」;工作流 `dwfrun-c1168402`(11-25 07:38 完成)的已验证清单也含「开工门:validate/analyze」。归档日复跑:validate 退出 0;analyze 退出 1,唯一原因是运行时产物 `apps/output/engine-input-cleanup-1125/numbered-copies.json` 已不在盘(非本会话今日清理所删,清理回执零命中;SHA256 在 AC8 在册),AC 10/13 属进度不算错。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && python3 ./.trellis/scripts/task.py validate 11-25-ch001-closeout-regen-thumb-video && python3 ./.trellis/scripts/task.py analyze 11-25-ch001-closeout-regen-thumb-video`
  - Expected: 两条都退出码 0;analyze 结论「结构健康」、AC 13 条、检查点步骤 6 条、无缺失文件。(analyze 只核 AC 计数、检查点步骤、被引用的文件和上下文清单,不核需求覆盖;需求到 Task 的对应看各 Task 标题下的 `Covers` 行。)
- [x] Step 2: 复刻件自检与修前对照。
  - 〔1203 归档补勾〕当时读数见检查点 Pre-change 与工作流 `dwfrun-c1168402` 已验证清单(「复刻件自检 31/31」);归档日复跑 `--selfcheck` → `自检 31/31 通过`、退出 0。库两组读数(现行判法丢槽 1273 张、最终判法丢槽 259 张)未复跑,资产库此后有增减。
  - Run(四条分开跑,前一条退出码是 0 再跑下一条):`cd /Users/zhengbingjin/Project/Github/MYStudio && S=.trellis/tasks/archive/2026-12/11-25-ch001-closeout-regen-thumb-video/research/slot_crop_replica.py`;`python3 -I -B $S --selfcheck; echo "exit=$?"`;`python3 -I -B $S --library --rule current > "$L/lib-current.txt" 2>&1; echo "exit=$?"; head -5 "$L/lib-current.txt"`;`python3 -I -B $S --library --rule final > "$L/lib-final.txt" 2>&1; echo "exit=$?"; head -5 "$L/lib-final.txt"`
  - Expected: 自检 `31/31 通过`;现行判法「丢槽 1273 张」;最终判法「丢槽 259 张」。(若第一章的参考图或资产库在执行前被别的会话改过,这两组数会变——照实记下,以当时读数为准。)
- [x] Step 3: 索引新鲜度。
  - 〔1203 归档补勾〕当时读数见检查点 Pre-change 与工作流 `dwfrun-c1168402` 已验证清单;首个工作流 run `dwfrun-630479a7` 曾因索引过期停在开工门(问题先落文档,不硬闯),按仓库规定增量刷新后重跑通过。归档日未复跑。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && python3 apps/build/scripts/gitnexus_freshness_check.py --strict`
  - Expected: 退出码 0 且无「索引建立之后有 N 个文件变过」;若提示过期,按它给的那条命令刷新后重跑一次(命令里三个参数一个都不能少,见 AGENTS.md「GitNexus 索引刷新更正」)。
- [x] Step 4: 影响面(四个符号各跑一次)。
  - 〔1203 归档补勾〕当时读数见检查点 Pre-change(四个符号直接调用方 1、1、3、1,与证据档一致);实现员报告里留有 `cropSlotReferenceToSinglePose`(直接调用方 1)与 `runImageWorkflowNodeGeneration`(直接调用方 1、风险低)两条改前影响面的原始输出(工作流 `dwfrun-c1168402` 结果)。归档日未复跑。
  - Run: MCP `impact({target:"cropSlotReferenceToSinglePose", direction:"upstream", repo:"MYStudio"})`;`impact({target:"upload_reference", file_path:"apps/backend/comfyui/uploads.py", direction:"upstream"})`;`impact({target:"mapProductionFlowNodesToStagePayloads", direction:"upstream"})`;`impact({target:"buildStoryboardCanonicalTransportInput", direction:"upstream"})`。MCP 不可用时:`node .gitnexus/run.cjs impact <符号> --direction upstream --repo .`
  - Expected: 与 `research/evidence-1125.md` §5 的表一致(直接调用方分别 1、1、3、1);`upload_reference` 仍是 HIGH,已知原因见该表。若出现新的调用方:停下来回频道报告。
- [x] Step 5: 共享文件静默窗。
  - 〔1203 归档补勾〕当时读数见检查点 Pre-change(preflight GREEN)与工作流 `dwfrun-c1168402` 已验证清单;归档日未复跑。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && python3 apps/build/scripts/preflight_gate.py apps/frontend/components/panels/studio/image-workflow/storyboard-slot-crop.ts apps/frontend/components/panels/studio/image-workflow/run-image-workflow-node-generation.ts apps/frontend/components/panels/studio/image-workflow/storyboard-canonical-context.ts apps/frontend/lib/studio/asset-image-kind.ts apps/frontend/lib/comfyui/storyboard/storyboard-overview-comfy.ts apps/frontend/components/panels/comfyui/comfy-canvas/stage-payload-map.ts apps/backend/comfyui/uploads.py`
  - Expected: 退出码 0、报告 GREEN。静默窗红灯:先查是谁在写(`git log`/`git status` 对齐修改时间),确认是已落定提交的残留后才 `--force`,并在频道里说明。
- [x] Step 6: 工作树。
  - 〔1203 归档补勾·口径注〕当时验的是「File Map 的 12 个待改文件无他链改动」(工作流 `dwfrun-c1168402` 已验证清单),工作树里另有他链在途件;下方检查点 Pre-change 写的「工作树只多本任务文件」是简写,以本注为准。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && git status --short`
  - Expected: 只有本任务目录 `.trellis/tasks/archive/2026-12/11-25-ch001-closeout-regen-thumb-video/` 下的新文件;File Map 里的 12 个待改文件都不在改动列表里。若有待改文件已被别人改过:停下来报告。

---

### Task 1:单姿裁切判据(R1)

Covers: R1
Verifies: AC1 AC2

**Files:**
- Modify: `storyboard-slot-crop.ts`、`asset-image-kind.ts`、`storyboard-canonical-context.test.ts`、`asset-image-kind.test.ts`

**Interfaces:**
- Consumes: `ASSET_IMAGE_NAME_KIND_TABLE`(`asset-image-kind.ts:15`,现有)
- Produces: `export type SinglePoseVerticalCrop`;`singlePoseCropRectVertical(image): SinglePoseVerticalCrop`;`cropSlotReferenceToSinglePose(dataUrl, role, loadImage?, imageName?)`;`export function isSinglePoseAssetImageName(name: string): boolean`

- [x] Step 1: 写失败测试(判据)。在 `storyboard-canonical-context.test.ts` 的 `stubCanvas` 之后加一个按比例坐标的画布桩:

  ```ts
  /** 按比例坐标画若干个前景矩形(其余为背景色):像素落在任一矩形内才是前景。 */
  function stubCanvasBoxes(...boxes: Array<[number, number, number, number]>) {
    const drawImage = vi.fn();
    const inside = (x: number, y: number, width: number, height: number): boolean => boxes.some(([x0, y0, x1, y1]) =>
      x / width >= x0 && x / width < x1 && y / height >= y0 && y / height < y1);
    const fillPixels = (width: number, height: number): Uint8ClampedArray => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const at = (y * width + x) * 4;
          const value = inside(x, y, width, height) ? 20 : 200;
          data[at] = value;
          data[at + 1] = value;
          data[at + 2] = value;
          data[at + 3] = 255;
        }
      }
      return data;
    };
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return {
        drawImage,
        getImageData: (_x: number, _y: number, width: number, height: number) => ({ data: fillPixels(width, height) }),
      } as unknown as CanvasRenderingContext2D;
    } as never);
    const toDataURL = vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,CROPPED");
    return { drawImage, getContext, toDataURL };
  }
  const stubCanvasBox = (x0: number, y0: number, x1: number, y1: number) => stubCanvasBoxes([x0, y0, x1, y1]);
  ```

  在 `describe("cropSlotReferenceToSinglePose")` 里加六条用例(图源对象与调用写法照该文件 :57-60 的 `VERTICAL`/`loader`;第 4 个实参直接写文件名字符串):

  | 用例名 | 图源 | 画布桩(在用例开头调一次) | 第 4 参 | 预期 |
  |---|---|---|---|---|
  | 竖幅单人满高(窄)=整张保留,不裁不丢 | `{ naturalWidth: 800, naturalHeight: 1200 }` | `stubCanvasBox(0.39, 0.03, 0.61, 0.97)` | `""` | 返回原 dataURL;`toDataURL` 没被调用 |
  | 方图单人满高=整张保留,不裁格 | `{ naturalWidth: 800, naturalHeight: 800 }` | `stubCanvasBox(0.41, 0.02, 0.59, 0.98)` | `""` | 返回原 dataURL;`toDataURL` 没被调用 |
  | 方图三格竖排=方图不裁格,判丢槽 | `{ naturalWidth: 800, naturalHeight: 800 }` | `stubCanvasBoxes([0.15, 0.03, 0.85, 0.30], [0.15, 0.37, 0.85, 0.63], [0.15, 0.70, 0.85, 0.97])` | `""` | `null` |
  | 探不出首格但文件名标了单人图类型=整张保留 | `{ naturalWidth: 600, naturalHeight: 1200 }` | `stubCanvasBox(0.2, 0.02, 0.8, 0.08)` | `"独孤剑尘_人物海报_2026年11月23日.png"` | 返回原 dataURL |
  | 探不出首格且文件名标的是多视图卡=丢槽 | `{ naturalWidth: 600, naturalHeight: 1200 }` | `stubCanvasBox(0.2, 0.02, 0.8, 0.08)` | `"晏燎_元婴期_三视图_v1.png"` | `null` |
  | 竖幅三视图卡仍裁首格 | `{ naturalWidth: 600, naturalHeight: 1200 }` | `stubCanvasBoxes([0.15, 0.05, 0.85, 0.32], [0.15, 0.40, 0.85, 0.66], [0.15, 0.73, 0.85, 0.95])` | `""` | `"data:image/png;base64,CROPPED"` |

  单条用例的写法(以第一条为例,其余同构):

  ```ts
  it("竖幅单人满高(窄)=整张保留,不裁不丢(1125:首块占高 >92% 判单人立绘)", async () => {
    const { toDataURL } = stubCanvasBox(0.39, 0.03, 0.61, 0.97);
    const load = loader({ naturalWidth: 800, naturalHeight: 1200 });
    const result = await cropSlotReferenceToSinglePose("data:image/png;base64,VERTICAL", "character", load, "");
    expect(result).toBe("data:image/png;base64,VERTICAL");
    expect(toDataURL).not.toHaveBeenCalled();
  });
  ```

  「返回原 dataURL 且 `toDataURL` 没被调用」的断言写法照上例;探不出那两条不需要 `toDataURL`,写成 `expect(result).toBe(…)` / `toBeNull()`。

  手推依据(实现后对不上就回来查):竖幅单人满高的首块占比 481/512=0.939、十字占用 106/160=0.66;方图单人满高首块 491/512=0.961;方图三格首块 138/512=0.27、十字 98/128=0.77;探不出的那条首块 30/512=0.059、十字 8/192=0.04;竖幅三视图卡首块 138/512=0.27。

  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && npm test -- storyboard-canonical-context.test > "$L/step.log" 2>&1; echo "exit=$?"; tail -40 "$L/step.log"`
  - Expected(RED):前两条与「文件名标了单人图类型」那条失败(实际得到 `null`);其余通过。失败原因必须是「返回了 null」,不是语法或桩的问题。
- [x] Step 2: 写失败测试(文件名判定)。在 `asset-image-kind.test.ts` 末尾加:

  ```ts
  describe("isSinglePoseAssetImageName · 整张就是一个主体的图(1125 分镜参考判据)", () => {
    it("单人图类型为真;多格卡与无标记为假;多个标记取最右", () => {
      expect(isSinglePoseAssetImageName("独孤剑尘_人物海报_2026年11月23日.png")).toBe(true);
      expect(isSinglePoseAssetImageName("晏燎_渡劫期_正视图_v1.png")).toBe(true);
      expect(isSinglePoseAssetImageName("管事_人物图_2026年10月25日.png")).toBe(true);
      expect(isSinglePoseAssetImageName("独孤剑尘_高清人头_2026年11月23日.png")).toBe(true);
      expect(isSinglePoseAssetImageName("独孤剑尘_人脸基准_2026年11月23日.png")).toBe(true);
      expect(isSinglePoseAssetImageName("独孤剑尘_美宣_2026年11月23日.png")).toBe(true);
      expect(isSinglePoseAssetImageName("独孤剑尘_无衣物定妆_2026年11月21日.png")).toBe(true);
      expect(isSinglePoseAssetImageName("晏燎_练气期_三视图_v1_人物海报_2026年10月19日.png")).toBe(true);
      expect(isSinglePoseAssetImageName("晏燎_元婴期_三视图_v1.png")).toBe(false);
      expect(isSinglePoseAssetImageName("独孤剑尘_人物多视图_2026年11月23日.png")).toBe(false);
      expect(isSinglePoseAssetImageName("独孤剑尘_人物多视图_背面_2026年11月23日.png")).toBe(false);
      expect(isSinglePoseAssetImageName("独孤剑尘_设定卡_全卡_2026年11月23日.png")).toBe(false);
      expect(isSinglePoseAssetImageName("独孤剑尘_表情差分_2026年11月23日.png")).toBe(false);
      expect(isSinglePoseAssetImageName("上官风_8b8d9271.png")).toBe(false);
    });
  });
  ```

  并在该文件的 import 里加上 `isSinglePoseAssetImageName`。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && npm test -- asset-image-kind.test > "$L/step.log" 2>&1; echo "exit=$?"; tail -25 "$L/step.log"`
  - Expected(RED):1 条失败,原因是 `isSinglePoseAssetImageName` 不是函数(导入为 undefined)。
- [x] Step 3: 实现 `isSinglePoseAssetImageName`。在 `asset-image-kind.ts` 的 `classifyAssetImageName` 之后加(设计见 `design.md` §3.1(d)):

  ```ts
  /** 整张就是一个主体的图(名字本身说明是单人立绘、人头或海报):分镜参考不裁,直接整张用。
   *  取最右标记,与 classifyAssetImageName 同口径;「人物多视图」型里的 _正视图_/_人物图_
   *  是全身立绘,也算单人;其余(三视图、多视图、设定卡、表情差分、无标记)为假。 */
  export function isSinglePoseAssetImageName(name: string): boolean {
    let bestAt = -1;
    let single = false;
    for (const [kind, markers] of ASSET_IMAGE_NAME_KIND_TABLE) {
      for (const marker of markers) {
        const at = name.lastIndexOf(marker);
        if (at > bestAt) {
          bestAt = at;
          single = kind === "人物海报" || kind === "美宣" || kind === "无衣物定妆"
            || kind === "高清人头" || kind === "人脸基准"
            || (kind === "人物多视图" && (marker === "_正视图_" || marker === "_人物图_"));
        }
      }
    }
    return single;
  }
  ```

  - Run: 同 Step 2
  - Expected(GREEN):全部通过。
- [x] Step 4: 实现判据。按 `design.md` §3.1(a)(b)(c)(e) 改 `storyboard-slot-crop.ts`,并在 `run-image-workflow-node-generation.ts:405` 把调用改成带图名(新增文件内小函数 `imageNameOfSlot`,取 URL 去查询串、逐段 `decodeURIComponent` 后的最后一段;`data:` 开头返回空串)。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && npm test -- storyboard-canonical-context.test asset-image-kind.test > "$L/step.log" 2>&1; echo "exit=$?"; tail -30 "$L/step.log"`
  - Expected(GREEN):两个文件全部通过(原 5 条 + 新 6 条 + 新 1 条)。
- [x] Step 5: 类型检查。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && npm run typecheck > "$L/step.log" 2>&1; echo "exit=$?"; tail -15 "$L/step.log"`
  - Expected: 无输出、`exit=0`。`singlePoseCropRectVertical` 的调用方只有 `cropSlotReferenceToSinglePose`,返回类型改了之后这里不应有别处报错;若报别处,说明有未登记的调用方,回频道报告。

---

### Task 2:丢槽即拒发(R3)

Covers: R3
Verifies: AC4

**Files:**
- Modify: `run-image-workflow-node-generation.ts`、`storyboard-canonical-context.ts`、`run-image-workflow-node-generation.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `cropSlotReferenceToSinglePose` 四参签名
- Produces: `buildStoryboardCanonicalTransportInput(shot, graph, targetNodeId)` 三参签名(去掉第 4 参)

- [x] Step 1: 改写三条旧用例(`run-image-workflow-node-generation.test.ts`),让它们表达新行为:

  | 位置 | 旧用例名 | 改成 | 断言 |
  |---|---|---|---|
  | :277 | 单姿裁切失败=丢槽并重排 `<imageN>`… | 「单姿裁切失败=拒发并点名,不送模型」 | 图与裁切桩不变;删掉 :288-290 两行 `mockImplementationOnce`;`await expect(runImageWorkflowNodeGeneration(graph, "gen-1", { addMaterial: () => "mat-1" })).rejects.toThrow(/第 1 张参考「赵四」没能确认是单人图/)`;`expect(aiManager.generateImage).not.toHaveBeenCalled()` |
  | :566 | 门A 复验:丢槽重排后的终稿仍过锚词门… | 「丢槽即拒发:场景槽健在也不重排、不送模型」 | 同上,正则换成 `/第 1 张参考「独孤剑尘」没能确认是单人图/` |
  | :787-822 | describe「1120 复核④(全槽裁失降级路)」+ 用例 | describe 改「丢槽即拒发(唯一槽裁失)」,用例改「唯一槽裁失=拒发,不再降级零槽文生图」 | 正则 `/第 1 张参考「赵四」没能确认是单人图/`;`generateImage` 没被调用 |

  再加两条(放在 :277 那条所在 describe 内):

  ```ts
  it("手写提示词在场且有槽被丢=拒发,手写提示词不会被替换", async () => {
    studioState.storyboards = [storyboardShot({ promptOverride: "独孤剑尘立于金水河码头，夜雨，按剑远眺。手写定稿全文。" })];
    const graph = {
      id: "override-drop-wf", target: { kind: "storyboard", id: "sb-1" },
      nodes: [
        { id: "ref-c1", type: "reference", title: "赵四", imageUrl: "data:image/png;base64,card-banner", continuityOrder: 1, source: { kind: "asset", assetType: "character", id: "asset-c1" } },
        { id: "gen-1", type: "generated", title: "成图", prompt: "p", aspectRatio: "16:9" },
      ],
      edges: [{ source: "ref-c1", target: "gen-1" }],
    } as ImageWorkflowGraph;
    const crop = vi.mocked(cropSlotReferenceToSinglePose);
    crop.mockReset();
    crop.mockImplementation(async (dataUrl: string) => (dataUrl.endsWith("card-banner") ? null : dataUrl));
    const { aiManager } = await import("@/lib/ai/ai-manager");
    await expect(runImageWorkflowNodeGeneration(graph, "gen-1", { addMaterial: () => "mat-1" }))
      .rejects.toThrow(/第 1 张参考「赵四」没能确认是单人图/);
    expect(aiManager.generateImage).not.toHaveBeenCalled();
  });

  it("手写提示词在场且参考齐全=逐字采用", async () => {
    const override = "独孤剑尘立于金水河码头，夜雨，按剑远眺。手写定稿全文。";
    studioState.storyboards = [storyboardShot({ promptOverride: override })];
    const graph = {
      id: "override-kept-wf", target: { kind: "storyboard", id: "sb-1" },
      nodes: [
        { id: "ref-1", type: "reference", title: "角色1", imageUrl: "data:image/png;base64,r1", continuityOrder: 1, source: { kind: "asset", assetType: "character", id: "a1" } },
        { id: "gen-1", type: "generated", title: "成图", prompt: "p", aspectRatio: "16:9" },
      ],
      edges: [{ source: "ref-1", target: "gen-1" }],
    } as ImageWorkflowGraph;
    const workflow = await import("@/lib/studio/image-workflow");
    vi.mocked(workflow.buildImageWorkflowGenerationRequest).mockImplementationOnce(realRequest.buildImageWorkflowGenerationRequest);
    vi.mocked(workflow.assertImageWorkflowContinuityCapability).mockImplementationOnce(realRequest.assertImageWorkflowContinuityCapability);
    const { aiManager } = await import("@/lib/ai/ai-manager");
    await expect(runImageWorkflowNodeGeneration(graph, "gen-1", { addMaterial: () => "mat-1" }))
      .resolves.toEqual({ imageUrl: "project-file://w/1.png" });
    expect(vi.mocked(aiManager.generateImage).mock.calls[0]![0].prompt).toBe(override);
  });
  ```

  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && npm test -- run-image-workflow-node-generation.test > "$L/step.log" 2>&1; echo "exit=$?"; tail -45 "$L/step.log"`
  - Expected(RED):三条改写的用例与「手写提示词在场且有槽被丢」失败,原因是「没有抛错」(`promise resolved instead of rejecting`);「逐字采用」那条若本来就通过,说明这个通道现在是对的,留作回归钉。
- [x] Step 2: 实现拒发与清理。按 `design.md` §3.2(a)(b)(c) 改两个源文件。错误文案逐字:

  ```ts
  const refused = droppedSlots.map((item) => `第 ${item.slot} 张参考「${item.title}」`).join("、");
  throw new Error(
    `${refused}没能确认是单人图(图片打不开、背景不是纯色,或是一张裁不出单人格的多视图卡),已停止出图。`
    + "请把这张参考换成单人立绘,或换成视图之间留有空隙的多视图设定卡后再试。",
  );
  ```

  - Run: 同 Step 1
  - Expected(GREEN):全部通过。
- [x] Step 3: 相邻回归。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && npm test -- run-image-workflow-semantic-gate run-image-workflow-character-gate storyboard-batch use-storyboard-batch-generation storyboard-identity-injection > "$L/step.log" 2>&1; echo "exit=$?"; tail -25 "$L/step.log"`
  - Expected: 全部通过。若有用例依赖「丢槽后重排」的旧行为而失败:把该用例改成拒发断言(同 Step 1 的写法),并在报告里列出改了哪几条。
- [x] Step 4: 类型检查。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && npm run typecheck > "$L/step.log" 2>&1; echo "exit=$?"; tail -15 "$L/step.log"`
  - Expected: 无输出、`exit=0`。
- [x] Step 5: 死代码确认。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && grep -nE "dropSlotIndexes|rebuiltInstruction|rebuiltInjection|rebuiltInjectionBase|effectiveSlots" apps/frontend/components/panels/studio/image-workflow/*.ts`
  - Expected: 无输出(这些名字在非测试与测试代码里都不剩;测试里的同名局部变量若只是巧合要逐个确认不是旧逻辑)。

---

### Task 3:磁贴预览名单源(R4)

Covers: R4
Verifies: AC5

**Files:**
- Modify: `storyboard-overview-comfy.ts`、`stage-payload-map.ts`、`stage-payload-map.test.ts`

**Interfaces:**
- Produces: `export function shotPreviewNameForId(id: string): string`(`storyboard-overview-comfy.ts`)

- [x] Step 1: 写失败测试。在 `stage-payload-map.test.ts` 的第一个 describe 里加一条,并在文件顶部 import `shotPreviewName`(来自 `@/lib/comfyui/storyboard/storyboard-overview-comfy`):
  - 〔1125 执行注〕并行链实现并随 `606bbbf9` 提交(实现员误记 606bbf9);本役按「不碰他链在途件」零改动,验收=门绿(7/7)+提交内容审计一致,派发方(主会话)核实后代勾。

  ```ts
  it("磁贴预览名与上传名同源(1125:my-shot-,不再有 manying-shot-)", () => {
    const byKey = new Map(mapProductionFlowNodesToStagePayloads(sevenNodes()).map((p) => [p.key, p]));
    const tile = byKey.get("storyboard")!.tiles![0]!;
    expect(tile.preview).toBe("my-shot-sb-1.jpg");
    expect(tile.preview).toBe(shotPreviewName({ id: "sb-1", mediaRef: { kind: "image", path: "project-file://p/x.png" } } as never));
  });
  ```

  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && npm test -- stage-payload-map.test > "$L/step.log" 2>&1; echo "exit=$?"; tail -30 "$L/step.log"`
  - Expected(RED):1 条失败,实际值是 `manying-shot-sb-1.jpg`。
- [x] Step 2: 实现。按 `design.md` §3.3 改两个源文件。
  - Run: 同 Step 1
  - Expected(GREEN):全部通过(原 6 条 + 新 1 条)。
- [x] Step 3: 相邻回归与全仓搜索。
  - 〔1125 执行注〕test:related 绿;全仓 grep 生产代码零 `manying-shot-<镜id>`;残留仅 `shot-node.js:14` 注释一处(File Map 外的引擎 web 代码注释,内容不受影响,如实披露不代改)。
  - Run(两条分开跑):`cd /Users/zhengbingjin/Project/Github/MYStudio/apps && npm test -- storyboard-overview-sync storyboard-overview-comfy storyboard-pipeline-comfy ComfyCanvasStudio > "$L/step.log" 2>&1; echo "exit=$?"; tail -20 "$L/step.log"`;`cd /Users/zhengbingjin/Project/Github/MYStudio && grep -rnE "manying-shot-" apps/frontend apps/backend --include="*.ts" --include="*.tsx" --include="*.py" --include="*.js" --include="*.mjs" | grep -v node_modules`
  - Expected: 测试全部通过;搜索只剩工作流占位名(`manying-shot-h3-placeholder*.jpg` 一类)与它们的契约测试,没有任何 `manying-shot-<镜id>` 形态。

---

### Task 4:同名参考上传覆盖与读回校验(R5)

Covers: R5
Verifies: AC6 AC7

**Files:**
- Modify: `uploads.py`、`test_uploads.py`

**Interfaces:**
- Produces: `upload_reference(image_b64, name, timeout=30.0) -> dict`(签名不变;应答名与请求名不一致时抛 `EngineOpError`)

- [x] Step 1: 写失败测试。在 `test_uploads.py` 末尾加三条:
  - 〔1125 执行注〕并行链实现并随 `606bbbf9` 提交;三条在盘(函数名与逐字稿不同、断言等价,URL 参数断言由 HEAD 旧测试承担),pytest 8 绿,派发方代勾。

  ```python
  def test_upload_sends_overwrite_as_form_field(home):
      # 引擎 0.46.2(server.py:471)只读表单字段;网址参数留着只是兼容旧引擎
      captured = {}

      def fake_urlopen(request, timeout=0):
          captured["url"] = request.full_url
          captured["body"] = request.data
          return _FakeResponse({"name": "my-ref-1-abc.png", "subfolder": "", "type": "input"})

      with patch("urllib.request.urlopen", side_effect=fake_urlopen):
          uploads.upload_reference(base64.b64encode(b"png-bytes").decode(), "my-ref-1-abc.png")

      assert "overwrite=true" in captured["url"]
      assert b'name="overwrite"\r\n\r\ntrue\r\n' in captured["body"]


  def test_upload_engine_landed_under_other_name_raises(home):
      # 引擎没读到覆盖标志时会落成「名字 (1).ext」——必须报错,不能回「已接受」
      def fake_urlopen(request, timeout=0):
          return _FakeResponse({"name": "my-ref-1-abc (1).png", "subfolder": "", "type": "input"})

      with patch("urllib.request.urlopen", side_effect=fake_urlopen):
          with pytest.raises(EngineOpError, match="同名覆盖"):
              uploads.upload_reference(base64.b64encode(b"png-bytes").decode(), "my-ref-1-abc.png")


  def test_upload_engine_landed_in_subfolder_raises(home):
      def fake_urlopen(request, timeout=0):
          return _FakeResponse({"name": "my-ref-1-abc.png", "subfolder": "nested", "type": "input"})

      with patch("urllib.request.urlopen", side_effect=fake_urlopen):
          with pytest.raises(EngineOpError, match="同名覆盖"):
              uploads.upload_reference(base64.b64encode(b"png-bytes").decode(), "my-ref-1-abc.png")
  ```

  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && PYTHONPATH=backend python3 -m pytest backend/comfyui/tests/test_uploads.py -q > "$L/step.log" 2>&1; echo "exit=$?"; tail -20 "$L/step.log"`
  - Expected(RED):3 条失败;第一条断言表单字段不成立,后两条 `DID NOT RAISE`。原 5 条仍通过。
- [x] Step 2: 实现。按 `design.md` §3.4(a)(b)(c) 改 `uploads.py`。
  - Run: 同 Step 1
  - Expected(GREEN):`8 passed`。
- [x] Step 3: 引擎域全量。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && npm run test:py -- --domain engines > "$L/step.log" 2>&1; echo "exit=$?"; tail -15 "$L/step.log"`
  - Expected: 退出码 0;报告 `apps/output/automation/python-tests-report.json` 里 engines 域 pass。
- [x] Step 4: 引擎实弹(AC7)。先确认引擎队列空:
  - 〔1125 执行注〕实现员未回传探针路径致工作流跳过,主会话补跑:队列 0/0 → 同名双传 → 落地同名、目录单文件、像素 (0,255,0)、`AC7 PASS` 退出码 0。
  - Run: `python3 -c "import json,urllib.request;op=urllib.request.build_opener(urllib.request.ProxyHandler({}));q=json.loads(op.open('http://192.168.0.101:17000/queue',timeout=20).read());print(len(q['queue_running']),len(q['queue_pending']))"`
  - Expected: `0 0`。不是就等它空,不要抢。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && MYSTUDIO_COMFYUI_BRIDGE_URL=http://192.168.0.101:17000 PYTHONPATH=backend python3 - <<'EOF'`
    ```python
    import base64, io, json, urllib.parse, urllib.request
    from PIL import Image
    from comfyui import uploads
    def png(color):
        buf = io.BytesIO(); Image.new("RGB", (64, 64), color).save(buf, "PNG")
        return base64.b64encode(buf.getvalue()).decode()
    name = "zz-overwrite-probe-1125.png"
    first = uploads.upload_reference(png((255, 0, 0)), name)
    second = uploads.upload_reference(png((0, 255, 0)), name)
    print("第一次落地:", first["name"], "| 第二次落地:", second["name"])
    op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    names = json.loads(op.open("http://192.168.0.101:17000/object_info/LoadImage", timeout=30).read())["LoadImage"]["input"]["required"]["image"][0]
    hits = [n for n in names if n.startswith("zz-overwrite-probe-1125")]
    print("引擎输入目录里的探针文件:", hits)
    data = op.open("http://192.168.0.101:17000/view?" + urllib.parse.urlencode({"filename": name, "subfolder": "", "type": "input"}), timeout=20).read()
    print("取回后左上角像素:", Image.open(io.BytesIO(data)).getpixel((0, 0)))
    assert first["name"] == name and second["name"] == name, "引擎没有按同名覆盖"
    assert hits == [name], "出现了带序号副本"
    assert Image.open(io.BytesIO(data)).getpixel((0, 0)) == (0, 255, 0), "内容不是第二张"
    print("AC7 PASS")
    ```
  - Expected: 两次落地名都是 `zz-overwrite-probe-1125.png`;探针文件只有 1 个;像素 `(0, 255, 0)`;末行 `AC7 PASS`。
- [x] Step 5: 删掉探针文件(我们自己的测试文件,可再生成)。按 `research/evidence-1125.md` §2.2 的办法写一个带 UTF-8 BOM 的 `.ps1`,内容一行 `Remove-Item -LiteralPath 'E:\IP\漫影工作室\comfyui\ComfyUI\input\zz-overwrite-probe-1125.png'`,scp 到 `E:/IP/tmp/` 执行,然后删两端的临时文件。
  - 〔1125 执行注〕主会话按 evidence §2.2 办法删除(deleted=1),object_info 残留 [],两端临时件净。
  - Run: `python3 -c "import json,urllib.request;op=urllib.request.build_opener(urllib.request.ProxyHandler({}));names=json.loads(op.open('http://192.168.0.101:17000/object_info/LoadImage',timeout=30).read())['LoadImage']['input']['required']['image'][0];print([n for n in names if n.startswith('zz-overwrite-probe')])"`
  - Expected: `[]`。

---

### Task 5:回归与对账

Covers: R1 R3 R4 R5
Verifies: AC1 AC5

**Files:**
- Verify: Task 1–4 的全部改动文件、`slot_crop_replica.py`

**Interfaces:** 无

- [x] Step 1: 相关测试快反馈。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && npm run test:related -- frontend/components/panels/studio/image-workflow/storyboard-slot-crop.ts frontend/components/panels/studio/image-workflow/run-image-workflow-node-generation.ts frontend/components/panels/studio/image-workflow/storyboard-canonical-context.ts frontend/lib/studio/asset-image-kind.ts frontend/lib/comfyui/storyboard/storyboard-overview-comfy.ts frontend/components/panels/comfyui/comfy-canvas/stage-payload-map.ts > "$L/step.log" 2>&1; echo "exit=$?"; tail -30 "$L/step.log"`
  - Expected: 退出码 0(必须带文件参数,裸跑不算数)。
- [x] Step 2: lint。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && npx eslint frontend/components/panels/studio/image-workflow/storyboard-slot-crop.ts frontend/components/panels/studio/image-workflow/run-image-workflow-node-generation.ts frontend/components/panels/studio/image-workflow/storyboard-canonical-context.ts frontend/lib/studio/asset-image-kind.ts frontend/lib/comfyui/storyboard/storyboard-overview-comfy.ts frontend/components/panels/comfyui/comfy-canvas/stage-payload-map.ts --max-warnings 0 > "$L/step.log" 2>&1; echo "exit=$?"; tail -20 "$L/step.log"`
  - Expected: 无输出、`exit=0`。
- [x] Step 3: 复刻件对账。前端单测的六个合成用例与复刻件 `--selfcheck` 的用例是同一套规则;再跑一遍复刻件的 19 镜表与全库表,确认读数没漂。
  - Run(四条分开跑,前一条退出码是 0 再跑下一条):`cd /Users/zhengbingjin/Project/Github/MYStudio && S=.trellis/tasks/archive/2026-12/11-25-ch001-closeout-regen-thumb-video/research/slot_crop_replica.py`;`python3 -I -B $S --selfcheck > "$L/sc.txt" 2>&1; echo "exit=$?"; tail -1 "$L/sc.txt"`;`python3 -I -B $S --rule final > "$L/ch1.txt" 2>&1; echo "exit=$?"; tail -1 "$L/ch1.txt"`;`python3 -I -B $S --library --rule final > "$L/lib.txt" 2>&1; echo "exit=$?"; head -5 "$L/lib.txt"`
  - Expected: `自检 31/31 通过`;19 镜 `0 镜`;全库「丢槽 259 张」。
- [x] Step 4: 改动面安全检查。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && git diff --name-only && git diff --stat | tail -3 && git diff -- apps/frontend apps/backend | grep -nE "child_process|exec\(|eval\(|subprocess|os\.system|shell=True|innerHTML|dangerouslySetInnerHTML" ; echo "grep-exit=$?"`
  - Expected: 改动文件只在本任务的 Modify 清单里;安全搜索无命中(`grep-exit=1`)。
- [x] Step 4b: 新保留的图抽看(风险 K1;人眼项,用户看)。从「现行判法丢、最终判法保留」的图里按内容块数分层随机抽 10 张,拼成一张总览图交用户看有没有多视图卡混在里面。
  - 〔1125 执行注〕池子 1014→1015,+1 经主会话逐张归因=本役 R2 入库的独孤背面单格(现行丢/最终留;已人审过的已知单人图),其余无变化,无需新的人眼轮。
  - Run(只读;输出一张总览和一张清单):`cd /Users/zhengbingjin/Project/Github/MYStudio && python3 -I -B .trellis/tasks/archive/2026-12/11-25-ch001-closeout-regen-thumb-video/research/slot_crop_replica.py --sample-newly-kept 12 --out "$L/newly-kept" > "$L/sample.txt" 2>&1; echo "exit=$?"; tail -15 "$L/sample.txt"`
  - Expected: 退出码 0;`$L/newly-kept/` 下有总览图 `newly-kept-sample.png` 与清单 `newly-kept-sample.json`。规划时(1125)已用同一个固定种子 20261125 抽过一次:池子 1014 张,抽出 12 张,看图员逐格看过全部是单人物插画、0 张多视图卡(名单见证据档 1.3)。所以本步只在池子不再是 1014 张(资产库加了新角色图)时才需要把新总览交用户看;池子没变就记一句「同规划时抽看,0/12」勾掉。
- [x] Step 5: 图谱改动分析(提交前还要再跑一次)。
  - 〔1125 执行注〕主会话跑 detect_changes(all):45 符号/10 文件,受影响流程=StudioView 族+并行链 PageAudit;partial:true(uploads.py 与两个测试文件未入图,已披露)。
  - Run: MCP `detect_changes({scope:"all", repo:"MYStudio"})`;不可用时 `node .gitnexus/run.cjs detect-changes --scope all --repo .`
  - Expected: `partial` 与 `truncated` 都是 false;受影响流程与本任务预期的调用方一致。`partial: true` 不算干净,查清后重跑。

---

### Task 6:覆盖安装与 App 内实弹(R1 R3 R4;用户明确说「打包」才做)

Covers: R1 R3 R4
Verifies: AC13

**Files:**
- Verify: 装机 App、诊断日志、画布

**Interfaces:** 无

- [x] Step 1: 打包并覆盖安装。
  - 〔1203 归档补勾〕提交 `476e5b10`(11-26 01:54)之后的第一次正式打包是 11-26 02:49 的包,当时按实物核对 12 项修复面全在(复查记录);其后各轮打包均含。归档日读数:装机包 12-03 12:01:22(`app.asar` 286,521,993 字节,sha256 `11ac2d20…`),`.zcode/workflow-drafts/asar_check_1126.py` 报「12 项里 12 项符合预期」、退出 0。各轮打包都由当轮会话经 `build-mac.sh` 执行,不是本任务会话。
  - 〔1126 复查注〕装机版现为 11-25 17:27 打包(并行链,取自当时工作树),解包逐项核到全部修复(含提交前的 R1/R3、已提交的 R4/R5、L4、头注句)。本步不代勾:本任务提交(476e5b10)之后的下一次正式打包才对应已提交状态。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && bash apps/build/packaging/build-mac.sh > "$L/step.log" 2>&1; echo "exit=$?"; tail -30 "$L/step.log"`
  - Expected: 退出码 0;脚本自带的 installed smoke 报告 `ok: true`。打包前工作树里若有别的会话未提交的启动即执行代码,先停下来问用户(AGENTS.md 与记忆里的「脏树打包前查启动即执行代码」)。
- [x] Step 2: 装机独立复核。
  - 〔1203 归档复跑·未按原步全过〕两向 asar 哈希 EQUAL、studio-manuals 树 EQUAL、工作台页面产物 EQUAL;`smoke:installed` 子步被「死守卫」按规拒跑(未设 `MANYYING_ALLOW_APP_LAUNCH=1`,装机冒烟只在用户亲口要打包时解锁),所以总退出码 1。装机冒烟随打包轮自带,本步不越守卫补跑。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && npm run verify:installed > "$L/step.log" 2>&1; echo "exit=$?"; tail -12 "$L/step.log"`
  - Expected: 退出码 0;两向 asar 哈希相等。
- [x] Step 3: 用户打开 App,进道劫项目第一章,在画布分镜面板看磁贴。**人眼项,用户看。**
  - 〔1203 归档补勾〕用户 1128 确认「正式库的重出绑定和画布缩略图 这个可以了」(prd AC10 下「1128 用户验收」注);1203 成片四步验收第 4 步再核通过。
  - Expected: 19 格都显示当前定稿缩略图,没有空白格、没有旧图。
- [x] Step 4: 用户在 App 里对 S08 点「重出本镜画面」。完成后读诊断日志。〔1203 用户裁定「不做,结案」(逐条过审第 1 条,选 A)〕理由=这一步会在正式项目里真重出一张并换掉 S08 已验收的定稿图(旧图只留作历史版本、人审要重新点、与已成片的正式片首帧对不上);代码面的依据=相关测试 78 条、隔离 Chromium 真实 PNG 探针 8/8、装机包实物核对 12/12,唯一缺的就是真应用里跑一次。当时事实留档:修复装机后(11-26 起)真应用里没有对任何镜点过「重出本镜画面」;诊断日志 11-04 起 30 个文件里 `storyboard-slot-reconciliation` 共 246 条、`storyboard-slot-pose-crop-failed` 共 86 条,最后一条分别停在 11-21 与 11-19,其后零条。以后在别的章用「重出本镜画面」时这条代码同样会跑,到时留意参考是否带全。
  - Run: `D="$HOME/Library/Application Support/漫影工作室/logs/diagnostics"; F="$D/diagnostics-$(date +%Y-%m-%d).jsonl"; grep -c "storyboard-slot-pose-crop-failed" "$F"; grep "storyboard-slot-reconciliation" "$F" | tail -1 | python3 -c "import json,sys; r=json.loads(sys.stdin.read()); print(r['context']['shotIndex'], [s['title'] for s in r['context']['slots']])"`
  - Expected: 第一行 `0`(当天此前没有别的丢槽事件时);第二行 `8 ['独孤剑尘']`。出图像不像由用户看。
- [x] Step 5: 用户在 App 里对一个带晏燎的镜(S11 或 S14)点「重出本镜画面」,看一眼有没有黑边影响。**人眼项,用户看。**结果记进交付记录(风险 K4)。〔1203 用户裁定「不做,结案」(逐条过审第 2 条,选 A)〕理由同上一步——要真重出就会换掉已验收的定稿图;处置=把「应用里重出带晏燎的镜,新图可能带黑边(晏燎参考图的透明边在引擎里是黑边,估计不到画面 4%)」记成已知限制(风险 K3),定稿图不动。当时事实留档:修复装机后真应用内没跑过重出路径,这一项没有人眼读数;本行原文写的「风险 K4」所指实为 K3。
- [x] Step 6: 故意挂一张空白图当参考点重出(验证拒发可见)。用户把任意一镜的一个角色参考换成一张纯色空白图后点重出。〔1203 用户裁定「不做,结案」(逐条过审第 3 条,选 A)〕理由=按本步写的做法测不到拒发——重出入口 `ensureStoryboardAssetReferences` 恒对齐(`storyboard-batch-generation-engine.ts:360–377`):资产参考节点与解析集不一致即整组换回资产库真图,所以手动换成空白图的角色参考一点重出就被换回,结果是照常重出并换掉画面;要真测到拒发,须让资产库里的角色图本身是空白图(动正式资产库)或另搭一次性测试。代码面依据=1128 已补「整图纯色即丢槽」,横幅/竖幅/方图 3 条参数化用例随他会话提交 `9c20e3331`(11-30 10:28)入库,相关测试 78 条,隔离 Chromium 真实 PNG 探针 8/8(含文件名带正视图标记的白图);现装 12-03 12:01 的包晚于该提交,按时间推定包含,未单独抽验。
  - Expected: 界面报错,文案含「没能确认是单人图」并点名那张参考;不出图。看完把参考换回去。**由用户操作与确认。**

---

### Task 7:参考节点对齐(R2)

Covers: R2
Verifies: AC3

**Files:**
- Create(新建): apps/build/scripts/campaigns/ch001_refnode_align_1125.py
- 写入(脚本内带备份):资产库 `assets.db`、`store/assets/files/role/独孤剑尘/` 与 `thumbs/` 各一个新文件;`store/studio-workflow/chapters/chapter-001/image-workflows-*.json` 里 5 个参考节点

**Interfaces:**
- Consumes: 引擎输入目录里的 `独孤剑尘_人物多视图_背面_2026年11月23日.png`;`studio-assets-storage.ts:330-375` 的入库做法
- Produces: 日志 `/Users/zhengbingjin/Project/IP/MA/workflow-images/chapter-001/_v3-wip/_notes/refnode-align-1125.json`

- [x] Step 1: 前置确认(三条都满足才继续)。
  - 〔1203 归档补勾〕工作流 `dwfrun-c1168402`(11-25 07:38 完成)的已验证清单含「对齐 --go + 独立读回核对」,结果项记「防呆:App 未运行 ✓」;脚本把三道前置做成了防呆,任一不过即退出码 2,实跑退出码 0 说明当时三条都成立。用户口头确认「改图那边已收笔」一句无留档。
  - Run: `ps -axo comm= | grep -c "漫影工作室.app/Contents/MacOS/漫影工作室"; find /Users/zhengbingjin/Project/IP/MA/workflow-images/chapter-001/_v3-wip -path "*/_work/*" -mmin -30 | wc -l; find /Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/11-16-storyboard-canonical-line -name prd.md -mmin -30 | wc -l`
  - Expected: 三个数都是 `0`(App 没开;改图的工作区 30 分钟没动;那份任务档 30 分钟没动)。再加一条机器查不了的:用户口头确认改图那边已收笔。
- [x] Step 2: 写脚本(行为契约见 `design.md` §3.5;头注写明用途、用法、防呆、1125 记到的哈希前 16 位 `82f38fd0510f3b77`;全量哈希在第一次 `--dry` 时打印出来,再填回常量)。
  - 〔1203 归档补勾〕脚本 `apps/build/scripts/campaigns/ch001_refnode_align_1125.py` 在 HEAD(随 `476e5b10` 入库,头注含契约出处与哈希常量);干跑读数没有单独留档,`--go` 首次即过、未被拦未重试(工作流 `dwfrun-c1168402` 结果项)。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && python3 -I -B apps/build/scripts/campaigns/ch001_refnode_align_1125.py --dry > "$L/step.log" 2>&1; echo "exit=$?"; tail -40 "$L/step.log"`
  - Expected(干跑,不写任何东西):打印「取图校验:465×1145,sha256=…」「资产库:将追加 1 条到独孤剑尘(现有 7 条 → 8 条)」「将改 5 个节点:S09 S12 S13 S14 S15」;核对部分分两段——「按角色核对:19/19 通过(晏燎已知例外 5 处:S11 S12 S13 S14 S15)」和「槽位组合对照(只报告):逐槽相同 3 镜 S06 S07 S18,不同 16 镜」;末行「干跑结束,未改动任何东西」;退出码 0。任何一条防呆不过:打印原因,退出码 2。
- [x] Step 3: 真跑。
  - 〔1203 归档补勾〕`--go` 退出码 0(11-25 14:24):资产库 7→8 条、改 5 个节点(S09 S12 S13 S14 S15)、按角色核对 19/19;回执 `_notes/refnode-align-1125.json` 在盘(3,535 字节);1125 执行证据与随后的背面单格换新注见 prd AC3。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && python3 -I -B apps/build/scripts/campaigns/ch001_refnode_align_1125.py --go > "$L/step.log" 2>&1; echo "exit=$?"; tail -40 "$L/step.log"`
  - Expected: 末尾「完成:资产库 7 → 8 条;节点改 5 个;按角色核对 19/19 通过(晏燎已知例外 5 处);备份 assets.db.bak-refnode1125-<时分秒> 与 5 个分片备份;指纹前后一致;日志已写」;退出码 0。
- [x] Step 4: 独立读回核对(不靠脚本自己的断言)。
  - 〔1203 归档补勾·附现状〕1125 的独立读回见 prd AC3。归档日按本步口径复跑:独孤图库仍 8 条、末条=背面单格、图文件在盘(`store/assets/files/role/独孤剑尘/`,419,762 字节,sha256 `40c906a8900f4024`);缩略图目录 11-26 14:52 起只剩海报一件(应用按需重生成,不是本任务的件)。**节点面已被后续工作取代**:1128 首章数据事故恢复与重出之后,现 19 个图工作流(140 个节点)里指向背面单格的参考节点为 0,独孤参考统一引用现用图 `独孤剑尘_1792420666478.png`(14 处)——`research/ch001-recovery-handoff-1128.md` 已预告自动对齐会替换背面参考,以 `11-28-ch001-storyboard-rebuild` 与 `11-28-ch001-video-campaign` 两档为准。另:本步命令里的前缀 `store/assets/` 应为 `store/assets/files/`(资产库 `filePath` 相对 `files/`),按原样跑会误报不在盘。
  - Run: `python3 - <<'EOF'`
    ```python
    import glob, json, os, sqlite3
    MA = "/Users/zhengbingjin/Project/IP/MA"
    con = sqlite3.connect("file:%s/store/assets/assets.db?mode=ro" % MA, uri=True)
    (images,) = con.execute("select images from assets where id='d715e3de-7c22-4a3d-ad6b-3af65b2fd9c9'").fetchone()
    last = json.loads(images)[-1]
    print("图库条数:", len(json.loads(images)), "| 末条:", last["name"])
    print("文件在盘:", os.path.isfile(MA + "/store/assets/" + last["filePath"]), "| 缩略图在盘:", os.path.isfile(MA + "/store/assets/thumbs/" + last["filePath"]))
    CH = MA + "/store/studio-workflow/chapters/chapter-001"
    hits = sorted(n.get("title") for p in glob.glob(CH + "/image-workflows-*.json") if ".bak" not in p for n in json.load(open(p, encoding="utf-8")).get("nodes", []) if isinstance(n, dict) and "背面" in str(n.get("imageUrl", "")))
    print("指向背面单格的参考节点:", hits)
    ```
  - Expected: `图库条数: 8 | 末条: 独孤剑尘_人物多视图_背面_2026年11月23日`;文件与缩略图都在盘;节点列表 `['独孤剑尘', '独孤剑尘', '独孤剑尘', '独孤剑尘', '独孤剑尘']`(5 个)。
- [x] Step 5: 脚本命名卫生。
  - 〔1203 归档补勾〕工作流 `dwfrun-c1168402` 已验证清单含「npm run lint:scripts(四个运维脚本)」;归档日复跑退出 0(「顶层零日期名命中」)。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && npm run lint:scripts > "$L/step.log" 2>&1; echo "exit=$?"; tail -8 "$L/step.log"`
  - Expected: 退出码 0(`campaigns/` 子目录的日期名是合法的)。

---

### Task 8:引擎带序号旧副本清理(R6;删除前要用户过目清单)

Covers: R6
Verifies: AC8

**Files:**
- Create(新建): apps/build/scripts/campaigns/engine_input_numbered_cleanup_1125.py
- 删除(远端):`E:\IP\漫影工作室\comfyui\ComfyUI\input\` 下名字匹配 `^my-shot-.*\(\d+\)\.(jpg|jpeg|png)$` 的文件

**Interfaces:** 无

- [x] Step 1: 列清单(只读)。脚本契约见 `design.md` §3.6。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && python3 -I -B apps/build/scripts/campaigns/engine_input_numbered_cleanup_1125.py --list > "$L/step.log" 2>&1; echo "exit=$?"; tail -40 "$L/step.log"`
  - Expected: 打印数量(1125 实数 299;装机后 App 再打开过画布的话会略有出入,照实记)、总字节、按用途分布、前 20 个样例、基名文件数量;清单写到 apps/output/engine-input-cleanup-1125/numbered-copies.json(运行时生成的产物)。退出码 0。
  - 实际（2026-11-25，退出码 0）：299 个带序号副本、172,724,988 bytes（164.72 MB），H3 29 个、磁贴 270 个，保留 39 个基名文件；清单 `apps/output/engine-input-cleanup-1125/numbered-copies.json`（generatedAt `2026-11-25T11:21:23Z`，SHA256 `9a9c48fbd988388ee9588855902690c19962076fcd20d18394ad9d121bf6f4a2`）。仅完成只读盘点，未执行 Step 2 用户批准或 Step 3 删除。
- [x] Step 2: **把清单给用户看,等用户明确同意。**用户不同意就停在这里,Task 8 结束(不删)。
  - 〔1125/1126 执行注〕清单已呈报(附件卡片+正文 299 个/164.72MB/基名 39);用户令「继续全部做完」×3,按此执行。
- [x] Step 3: 删除(数量必须与清单一致才执行)。
  - 〔1125/1126 执行注〕删前复核仍 299/基名 39/队列 0/0;逐个删除 299 个;删后带序号 0、基名 39 原样;主会话独立复核一致。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && python3 -I -B apps/build/scripts/campaigns/engine_input_numbered_cleanup_1125.py --delete --confirm <清单里的数量> > "$L/step.log" 2>&1; echo "exit=$?"; tail -30 "$L/step.log"`
  - Expected: 打印「删前:带序号 N 个 / 基名 M 个」→「Windows 侧逐个删除 N 个」→「删后:带序号 0 个 / 基名 M 个」;退出码 0;两端临时文件已删。
- [x] Step 4: 独立复核。
  - 〔1125/1126 执行注〕object_info:my-shot 39 个全为基名、带序号 0、探针残留无;背面单格仍在引擎 input(重出时按名覆盖)。
  - Run: `python3 -c "import json,re,urllib.request;op=urllib.request.build_opener(urllib.request.ProxyHandler({}));names=json.loads(op.open('http://192.168.0.101:17000/object_info/LoadImage',timeout=30).read())['LoadImage']['input']['required']['image'][0];m=[n for n in names if n.startswith('my-shot-')];print('my-shot 总数',len(m),'带序号',sum(1 for n in m if re.search(r'\(\d+\)\.(jpg|jpeg|png)$',n)))"`
  - Expected: `带序号 0`;总数等于删前的基名数 M。

---

### Task 9:B 腿水合修复登记核对(R7)

Covers: R7
Verifies: AC9

**Files:**
- Verify: `apps/frontend/stores/studio/storyboard-batch-session-store*.ts`、`storyboard-h3-video-session-store*.ts`

**Interfaces:** 无

- [x] Step 1: 确认提交仍在 HEAD 祖先链上、文件此后没被改回。
  - 〔1203 归档复跑〕`ancestor-exit=0`;`status: "interrupted" as const` 计数 1。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && git merge-base --is-ancestor 24189f5d HEAD; echo "ancestor-exit=$?"; grep -c 'status: "interrupted" as const' apps/frontend/stores/studio/storyboard-batch-session-store.ts`
  - Expected: `ancestor-exit=0`;计数 ≥ 1。
- [x] Step 2: 跑测试。
  - 〔1203 归档复跑〕`Test Files 2 passed (2)`、`Tests 14 passed (14)`、退出 0。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && npm test -- storyboard-batch-session-store storyboard-h3-video-session-store > "$L/step.log" 2>&1; echo "exit=$?"; tail -12 "$L/step.log"`
  - Expected: `Test Files  2 passed (2)`、`Tests  14 passed (14)`。
- [x] Step 3: 在交付记录里写明:本件只登记、零代码改动。记忆档 `poller-four-leaks-1121.md` 里「store 水合不归一…候令修」那句在 1125 规划时已改成已毕(`24189f5d`),这里只核一眼没有被改回去。
- [x] Step 4: 给 `11-16-storyboard-canonical-line/prd.md` 速查表那一行「在册未闭:App 单姿裁切丢参考槽候裁」补回链(手术式单行追加「→ 已立项 11-25-ch001-closeout-regen-thumb-video」)。前置:该文件 30 分钟内无写入、`git status --short -- .trellis/tasks/11-16-storyboard-canonical-line` 为空;不满足就跳过并记下原因,不硬写。
  - 〔1126 复查注〕该档 11-25 13:20 起无写入;回链已由其主人在 13:20 补上(grep `11-25-ch001-closeout`=1),本步无需再动。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && find .trellis/tasks/11-16-storyboard-canonical-line -name prd.md -mmin -30 | wc -l && git status --short -- .trellis/tasks/11-16-storyboard-canonical-line | wc -l`
  - Expected: 两个数都是 `0` 才动;改完 `git diff --stat -- .trellis/tasks/11-16-storyboard-canonical-line/prd.md` 显示 `1 file changed, 1 insertion(+), 1 deletion(-)`(在原行末尾追加,不新增行)。

---

### Task 10:第一章视频段发车(R8)

Covers: R8
Verifies: AC10 AC11 AC12

**Files:**
- Existing(本轮静态核验): apps/build/scripts/campaigns/ch001_video_gate_1125.py、apps/build/scripts/campaigns/ch001_video_postcheck_1125.py
- 产物(由 App 写):各镜媒体引用变成视频、视频文件落项目媒体目录

**Interfaces:** 无

- [x] Step 1: 核实两个现存脚本符合 §3.7 的只读用途；AST 与 `--help` 均通过。未运行视频门检或发车。证据：`research/ch001-video-tools-static-verify-20261125.md`。
- [x] Step 2: 门检。**先请用户看过 19 张首帧并点头,才带 `--first-frames-approved`。** 〔1128 11:29 复核〕四门通过，退出 0。S08 人审指纹与当前首帧一致，Windows 队列 0/0。Mac 正式库审计退出 0，登记与实盘均为 11,642。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && python3 -I -B apps/build/scripts/campaigns/ch001_video_gate_1125.py --shot 8 --first-frames-approved > "$L/step.log" 2>&1; echo "exit=$?"; tail -40 "$L/step.log"`
  - Expected: 四门逐项 `PASS` 与依据(G1 打印 19 镜首帧齐全与两处「最近修改时间」;G2 打印 S08 台词、时长 7 秒、首帧路径;G3 打印队列 `0 0`;G4 打印 S08 当前媒体引用是图);`exit=0`。任一门 `FAIL`:退出码 1,打印差什么。
  - 〔1126 04:4x 执行注·新增前置〕主干 `759ab6c3`(1125 用户令)加了分镜图人审硬门:未过人审的镜不能出视频,人审只能用户本人在应用工作台「人审」区点。门检脚本的 G1 已补机检这道门(详见下方「复查记录二」)。所以 Step 2 之前要先有:用户在应用里对 S08 点人审通过;批量(Step 6)之前 19 镜都点通过,且门检带 `--all-shots`。本步仍未执行:现 19 镜 `imageReview` 均无记录,带旗标运行 G1 仍 FAIL 于「人审门未过:S08(待审)」。
- [x] Step 3: 用 S08 的单镜工作流试发，等待出片回库。主线母体是 `1_漫影自研/单镜.json`，默认 R2V 多参考，经一采、二采、ReCaVSR 三采，四采修脸旁路。
  - 〔1203 归档补勾·移交〕用户 1128 把首章视频制作交给其他任务,本任务停止试发与批量(prd AC11 下「1128 用户交接」注);本步不是在本任务内执行的。接手方 `11-28-ch001-video-campaign`(已归档 2026-12)完成:S08 试片先行,其后 19 镜 4K 全部落库;其 AC13 记「S08 试片经代审认可(第五号令)」。
  - 〔1128 入口勘误〕先前建议的「H3 出片·960P 生产」是整章入口，原建议利用人审过滤只排入 S08，现撤回该试发指引。单镜入口是「分镜视频生成 → 单镜视频生产 → S08 行的 H3」。源码与 10:16:53 装机包均确认，该入口在 `session: null` 时打开旧画布模板。试发前须确认实际打开三采单镜工作流且回写目标绑定 S08。试片验收前，其余 18 镜保持待审。
  - 〔1128 11:40 单镜接线复核〕11:37:21 装机包仍含上述分支。R2V 画布组装另有两处要验：组装调用仍借用旧模板锚点，且画布 MyShot 3061 接二采 SaveVideo 3071。接回三采入口时，离线验收必须覆盖无会话默认 R2V、过审的 S08 首帧和原台词注入、输出路径绑定 S08、MyShot 只登记三采终档。装机后再按 Step 4 核对实际回库。
- [x] Step 4: 核对试发产物(AC11)。
  - 〔1203 归档补勾·移交〕由接手方完成;按本任务原判据的读数=分辨率 3840×2220 ✓、音轨 ✓、时长差 ≤0.1 秒 ✗(S08 实测 7.324 秒,差 +0.324 秒)。接手方裁定该容差与 17k+5 帧网格结构性不相容(名义秒必多 1–16 帧),改以帧数判据 19/19 通过,并明记「判据脚本属 11-25 役不改」。即本步 Expected 的「三项都达标、exit=0」按字面未达,按该裁定结案。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && python3 -I -B apps/build/scripts/campaigns/ch001_video_postcheck_1125.py --shot 8 > "$L/step.log" 2>&1; echo "exit=$?"; tail -15 "$L/step.log"`
  - Expected: 打印「S08 媒体引用=视频」「时长 X.XX 秒(目标 7.0,差 Y)」「3840×2220」「音轨 1 条」;三项都达标,`exit=0`。
- [x] Step 5: **用户看 S08 成片**(独孤造型、口型、有没有黑边、是不是背身/正面与提示词一致)。认可才往下;不认可就回到方案(不在本任务里硬跑批量)。
  - 〔1203 归档补勾·移交〕S08 试片由接手方按用户第五号令(「你替我审核」)代审认可,不是用户本人看片;成片整体经用户 1203 四步验收答复「可以，都通过」。
- [x] Step 6: 批量。S08 试片验收后，重跑 Step 4 的规格核对，再运行 `python3 -I -B apps/build/scripts/campaigns/ch001_video_gate_1125.py --shot 9 --first-frames-approved --all-shots --after-pilot`。预期 S08 视频在盘、剩余 18/18 首帧和人审指纹核对通过，四门通过且退出 0。随后在 App 分镜面板点「H3 出片·960P 生产」。期间不打包、不部署、不重启 App。数小时。
  - 〔1203 归档补勾·移交〕批量由接手方 `11-28-ch001-video-campaign` 执行,19 镜视频全部落库;`--after-pilot` 新门检的离线定向复验见下一行 1128 注。
  - 〔1128 接续修正〕旧批量口径要求 S08 仍是图，与 Step 4 要求 S08 已回库为视频冲突。新门检只在显式的试片验收后模式下识别已回库的 S08，其余镜继续逐镜核对。离线定向复验：`python3 -I -B .trellis/tasks/archive/2026-12/11-25-ch001-closeout-regen-thumb-video/research/check-video-gate-after-pilot.py`。
- [x] Step 7: 核对全部(AC12)。
  - 〔1203 归档补勾·移交〕归档日复跑 `ch001_video_postcheck_1125.py --all`:19 镜媒体引用=视频 19/19、3840×2220 19/19、音轨 19/19;时长差 ≤0.1 秒只有 3/19 过(16 镜超差 +0.107 至 +0.682 秒),总读数「3/19 通过,失败 16」、退出 1,与接手方 1129 留档读数相同。本步 Expected 的「19/19 通过、exit=0」按字面未达,按接手方帧数判据裁定与用户 1203 成片验收结案。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && python3 -I -B apps/build/scripts/campaigns/ch001_video_postcheck_1125.py --all > "$L/step.log" 2>&1; echo "exit=$?"; tail -30 "$L/step.log"`
  - Expected: 19 行逐镜读数全部达标;末行 `19/19 通过,失败 0`;`exit=0`。
- [x] Step 8: 用户逐镜看片。成片的视觉与叙事验收由用户做。
  - 〔1203 归档补勾〕用户 1203 对 19 镜成片的四步验收表答复「可以，都通过」(成片役归档记录);逐镜单独看片这一环由接手方按用户令以代审方式进行,见其 prd AC12/AC13 注。

---

### Task 11:收官

Covers: R1 R2 R3 R4 R5 R6 R7 R8
Verifies: AC1–AC13(逐条回勾,附证据)

**Files:**
- Verify: 全部改动

**Interfaces:** 无

- [x] Step 1: 全量收官门。〔1203 用户裁定「免,结案」(逐条过审第 4 条,选 A)〕事实留档:整门退出 0 当时就未达成——`run-quality-gate.mjs --skip-release` 两轮都被 my_nodes 域 21 条主干既有红拦停(与本任务无关),其余阶段逐个补跑的读数见「执行检查点 Full-scope」执行注;`build:mac`+`smoke:desktop` 未由本会话跑。1203 核明:原样 `npm run test:all` 在 Mac 上含发版阶段(`build:mac`=`build-mac.sh`,打包并覆盖安装,再加 `smoke:desktop`),等于打包覆盖安装,须用户明确说「打包」才能跑;现在补跑测的也是今天的整棵树,不是本任务当时的改动,故免。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && npm run test:all > "$L/step.log" 2>&1; echo "exit=$?"; tail -40 "$L/step.log"`
  - Expected: 退出码 0;`apps/output/automation/quality-gate-report.json` 整体 pass(报告 JSON 为准,不看控制台尾巴)。这条包含 darwin 上的 `build:mac` 与桌面冒烟,耗时长,批量出片期间不要跑。
- [x] Step 2: 图谱改动分析(提交前最后一次)。〔1203 用户知悉,结案(逐条过审第 6 条)〕事实留档:三笔提交里 `f38a4ed5`、`1908697d` 提交前已跑——受影响执行流 0、风险低,见「复查记录二」;主提交 `476e5b10` 提交前没有运行记录,现已无法对该笔单独补做。
  - Run: MCP `detect_changes({scope:"all", repo:"MYStudio"})`
  - Expected: `partial`、`truncated` 都是 false。
- [x] Step 3: 六道门报告(检查员格式):build/aggregate、TypeCheck、Lint、Tests、Security grep、Diff review、Overall、Target Acceptance(装机实弹那一栏如实写 VERIFIED / FAILED / NOT PERFORMED)。
  - 〔1203 归档补勾·未按原步〕没有出检查员固定格式的六道门报告;各门读数记在「执行检查点 Per-task review」执行注(typecheck 全树 0 错、eslint 0 警告、安全 grep 零命中、B 腿 14 条、AC7 实弹、对齐读回 19/19、`606bbbf9` 逐条对设计)。Target Acceptance 栏如实写:装机实弹=部分通过(Task 6 Step 1–3 过,Step 4–6 未做)。
- [x] Step 4: 沉淀规范判断(`trellis-update-spec`)。至少过一遍这三条要不要写进 `.trellis/spec/`: 〔1203 用户裁定「不写」(逐条过审第 5 条,选 A)〕理由:三条已有去处——同名覆盖与缩略图名单源两条在《作图错题集》G-04 与 `uploads.py` 头注,参考图判法六步与丢槽即拒发写在 `storyboard-slot-crop.ts` 头注,离使用处更近;且 `.trellis/spec/backend/comfyui-integration.md` 已 65 KB,超过上下文注入上限 32 KB,再写进去新内容也进不了会话上下文。当时没做、没留理由,如实记。
  - 引擎同名覆盖的标志必须放表单字段、返回名必须读回校验(候选位置:`.trellis/spec/backend/comfyui-integration.md` 新增一节 Scenario);
  - 分镜参考图的判法与「丢槽即拒发」(候选位置:前端 spec 的分镜生图相关小节);
  - 画布缩略图名单源(候选位置:ComfyUI 集成契约)。
  写或不写都要在交付记录里留一句理由。
- [x] Step 5: 提交计划先给用户确认(文件清单、每个文件为什么改、验证结果、剩余不确定性),确认后:
  - 〔1125/1126 执行注〕提交已落 `476e5b10`(12 文件,+1807/-178,含 4 个运维脚本 -f);L4 随 `cca5200b` 入库;提交钩子三样全过。
  - Run: `cd /Users/zhengbingjin/Project/Github/MYStudio && bash apps/build/scripts/commit_gate.sh -m "<提交信息>" -- <逐个路径>`
  - Expected: 必须用 `bash` 直跑;双向对账绿;提交后 `git show HEAD --stat` 的件数与计划一致。
- [x] Step 6: 提交之后、用户同意后 `/trellis:finish-work` 归档与记日志。
  - 〔1203〕用户令「相关做完的内容，就给我归档吧」,本步即本次归档。

---

## 执行检查点(验收门;每个检查点都有当前磁盘证据才勾)

- [x] 检查点 Pre-change:Task 0 六步全过(文档 validate/analyze 退出码 0、复刻件自检 31/31、索引新鲜、四个符号的影响面与证据档一致、preflight GREEN、工作树只多本任务文件)。
- [x] 检查点 RED:Task 1–4 的失败测试都因「目标行为还没有」而失败(返回了 null / 没有抛错 / 表单里没有覆盖字段 / preview 是 manying-shot-),不是语法、路径、环境或测试自身的问题。〔1203 用户知悉,结案(逐条过审第 6 条)〕事实留档:Task 1/2 的 RED 由实现员亲证;Task 3/4 的 RED 运行证据当年没留,现已不可补——实现在并行链里先于检查落地;以实现在盘、门禁全绿、`606bbbf9` 内容审计代证,见下方执行注。
  - 〔1125 执行注〕Task1/2 的 RED 由实现员亲证;Task3/4 实现来自并行链,RED 无运行证据(mtime 测试先行仅旁证)——以「实现在盘+五道门全绿+606bbbf9 内容审计」代证,本框保持未勾如实。
- [x] 检查点 GREEN:Task 1–4 的目标测试全过,Task 5 的相关测试、类型检查、lint 无新增报错;复刻件三组读数(31/31、19 镜 0 丢、全库 259)与文档一致。
- [x] 检查点 Per-task review:检查员的报告里 Critical/Important 都已修并复检;开放项要么闭合,要么写明被什么阻塞。
  - 〔1125 执行注〕主会话独立复核:typecheck 全树 0 错、eslint 白名单非测试文件 0 警告、安全 grep 零命中、B腿 14 条+祖先链过、AC7 实弹+探针清零、对齐读回 19/19、`606bbbf9` 逐条对设计;§3.4(c) 头注句已补(pytest 8 绿)。
- [x] 检查点 Full-scope verification:`npm run test:all` 退出码 0 且报告 JSON 整体 pass;`detect_changes({scope:"all"})` 的 `partial`、`truncated` 都是 false;AC1–AC12 逐条有证据。〔1203 用户裁定,结案(逐条过审第 4、6 条)〕`test:all` 整门用户裁定免(理由见 Task 11 Step 1),`detect_changes` 对主提交无运行记录一节用户知悉(见 Task 11 Step 2);AC1–AC12 逐条证据在 prd,其中 AC11/AC12 的时长容差一项按接手方裁定结案;分阶段读数见下方执行注。
  - 〔1125 执行注·补检〕并行链在途件全部提交后工作树只剩本任务 9 个文件,主会话跑了 `run-quality-gate.mjs --skip-release`(两轮)并把被失败即停拦下的阶段逐个补跑:focused-tests 323 过、typecheck 0 错、lint 过、engines 域 1200 过(首轮 `test_engine_stop_race.py` 1 条时序偶发 error,单跑 5/5 过,既有)、**my_nodes 域 21 条失败=主干既有红(产线数据 `qi21_bases.json` 11-24、`my_shot.py` 11-23 被他链改动而测试未随迁;失败模块无一引用本任务文件)**、其余四个 Python 域过、hygiene GREEN、全量 vitest 992 文件/9588 条过、aitoearn 冒烟过、design-lint 过;`build:mac`+`smoke:desktop` 未由本会话跑(发版阶段,要你下令;并行链 15:05 的打包已把本任务修复带上)。聚合门对任何人都要等那 21 条既有红修掉才可能整绿;提交钩子只跑 typecheck/eslint/design-lint,不受其阻。
- [x] 检查点 Human review:提交清单、修改原因、验证结果、剩余不确定性已交用户;用户明确批准后才提交与归档。
  - 〔1203 归档补勾〕1126 两次「确定没有其他问题了吧/了吗」复核后呈报(复查记录、复查记录二)。提交:主提交 `476e5b10` 落在用户「继续全部做完」令下,提交清单是否先过目没有记录;后两笔 `1908697d`、`f38a4ed5` 有用户 1126「提交」令。归档:用户 1203 令「相关做完的内容，就给我归档吧」。

## 复查记录(1126 02:3x–02:5x,用户问「确定没有其他问题了吧」)

- **代码**:提交 `476e5b10`、`606bbbf9` 均在 HEAD 祖先链;HEAD 内逐数核对——拒发文案 1、`isSinglePoseAssetImageName` 1、`shotPreviewNameForId` 1、生产代码旧磁贴名 0、上传表单覆盖字段 1、重出提示 1、四个运维脚本在库 4。
- **存盘**:库内背面单格 sha256 `40c906a8900f4024`(去杆版);独孤图库 8 条、5 个背身镜节点指背面单格;`e7-audit` 19 镜 `ok:true`;存盘自 11-25 14:24:30 起未被写。
- **他链在途**:工作树 45 个在途文件属别的链(`11-25-storyboard-human-review-gate` 等),其 diff 未触碰本任务修复面(grep 空)。
- **应用内**:装机版 17:27;应用 02:16:58 重启后画布同步真实跑过——sidecar 日志 `image-gen-20261126-021702.log` 里 `POST /comfy/bridge/reference` **38 次、全部 200**(更正:02:5x 前误记「70 余次」,逐条重数后是 38;17:32 那次运行是 0 次)。诊断日志里的 error 全是本地 TTS 健康检查(`127.0.0.1:17593`)连不上(截至 02:47 共 76 条,每次启动与轮询都会再添,数目会长),与本任务无关。
- **引擎停机(外部)**:02:17:55 引擎日志无报错戛然而止;Windows 应用日志无 python/ComfyUI 崩溃记录、无电源事件;02:30:27 有经 SSH 启动的 `pip install opencv-contrib-python==5.0.0.93`(不属于仓库任何脚本);Windows 上漫影应用主进程已关闭;引擎家 01:54:57 曾被重启并新载入 `FreeVideo` 自定义节点。判定=别的会话在做引擎/插件维护,**与本任务 01:56 的副本删除无关**(删后引擎正常服务 22 分钟并完成了应用的真实上传)。引擎恢复前:视频门 G3 不过、画布磁贴取不到图。
- **引擎停机的补证(02:5x)**:Windows 上现监听 17000 的引擎进程启动于 **02:40:54**;应用本地服务日志末尾有一条 `POST /comfy/ssh/restart-engine` 200——这个回执要等引擎最终应答才记,所以写在恢复之后。代码里只有设置页「重启引擎」按钮会调这个接口(`use-engine-sync-admin.ts:280`),访问日志不记调用者,分不出是人在设置页点的还是别的会话调的;**本会话没有调用过这个接口**。同一处另有 7 个 GET 回 403(torch-info 2、ssh/status、engine/remote、engine-sync-manifest、engine-plugin-health、workflows 各 1),是没带对令牌的请求被按设计拒绝,之前同样的接口都是 200。随后 02:44:20 应用正常退出(code 0),02:44:34 另一会话启动 `build-mac.sh` 打包(HEAD 已到 `96554076 fix(engine-sync)…`)。结论不变:引擎的停与起都不是本任务的操作。
- **引擎恢复后的两件小事(都已完成)**:①只读门检重跑:G2/G3/G4 PASS、G1 FAIL(只缺 `--first-frames-approved`);②引擎输入目录里的旧(修前)背面单格已用现版同名覆盖,读回 419762 字节、sha256 与库内 `40c906a8900f4024` 一致。
- **记忆索引**:曾达 204 行(超 200 上限,末尾 4 行不被加载),已按记忆卫生规合并同战役行到 200 行(断链 0、未入索引 0),备份在 `memory-backup-1124/retired-1126/`。
- **装机版换成新包(02:5x 复核)**:02:44:34 另一会话经 `build-mac.sh` 打包(HEAD 到 `96554076`,该提交 02:45:00 落地),现装的是 **11-26 02:49:29 的包**(`app.asar` 286,280,290 字节,sha256 `3c9c1db9e1ae53dfd0a2fdc633c317bb66b6ac967501520b78e64d0427744d14`)。按实物核对(`.zcode/workflow-drafts/asar_check_1126.py`,只读:解析 asar 头逐文件数标志串;后端 Python 散装在 `Resources/backend`,不在 asar 里)**12 项全过**:拒发文案 1、拒发日志号 1、磁贴名单源模板串 1、旧磁贴名拼镜号形态 0、已废函数名 `safePreviewName` 0、单人图标记 `_正视图_` 16 / `_人物图_` 5、重出提示 1、`uploads.py` 表单覆盖字段 1 / 读回报错 1 / 头注句 1、新鲜度凭据(02:45 提交加的 `__pycache__` 过滤行)1。三个提交涉及的 24 个文件工作树与 HEAD 一致,唯 `ComfyCanvasStudio.tsx` 带他链在途改动(+4 行,不碰本任务修复面)。
- **自纠两处**:①「缩略图上传 70 余次」是错数,实数 38 次(见上);②`shotPreviewNameForId` 所在文件是 `apps/frontend/lib/comfyui/storyboard/storyboard-overview-comfy.ts`(此前记成 `lib/studio/` 下,路径不存在时 git 不报错只输出为空,导致一次「工作树一致」核对对该文件落空——已按真实路径重核,并改为逐个断言文件存在)。
- **尺子的教训**:渲染包里 `manying-shot-` 有 34 处,全是 H3 工作流模板占位名(`h3-placeholder` 19、`h3-ref-placeholder` 13、`h3-lastframe-placeholder` 2);数旧磁贴名必须排除这三种,第一版尺子太粗报了假红。
- **403 的机制**:转发远端时鉴权失败会先打印「远端 401/403 触发令牌自愈重试」再回 403(`server.py:379`),日志里没有这一行——所以那 7 个 403 是本机令牌校验拒的(`_authorized`,fail-closed),即没带对令牌的请求;应用自己的同类请求前后都是 200,02:47 那次启动 15 行日志无非 200。不是故障。
- **首帧总览看图员读数(参考,判定归用户)**:19 格逐格看过(整图 OCR 确认 S01–S19 编号后裁格放大);未见重复人物;14 个可见背囊/剑包的格子(S03、S04、S08–S19)缠布卷都是一根;未见多手/多指/断肢/脸部畸形/成行文字;唯一存疑=S16 手中白色长条物(短柄刀还是布片/纸卷,中等置信);另注 S01/S02/S05/S06/S07 主角是黑发男(照给定口径填报,非问题)。**这条读数被用户推翻一处:S11(见下节)。**

## S11 局部修件(1126 03:1x 起,用户看首帧总览点破「中间那个人像不完整」)

- **问题**:S11 中间背对镜头的男孩只有头和一段圆拱形的背,没有手臂、看不出腿;底账 `_v3-wip/_meta/s11-draft.txt` 写的是「男孩盘坐,嘴微张、下颌微收、胸口舒展」,独孤右掌贴他后背上部。看图代理上一轮把 S11 报成「无明显缺陷(扶童双手五指正常)」,主会话照搬呈报——两条都收进了《作图错题集》F-04。
- **动手前四查**:半小时内无别的会话发车(工作件最新为 11-25 11:31);引擎队列空;S11 在入库清单(`persist-manifest.json` 的 11 号);一采图不在盘(S11 经应用链出图,工作流只存成图)。
- **修法**(1125 局部修件配方,只改那一块;产物在 `_v3-wip/q1-native/`):
  1. 以入库版定稿 `S11-dugu-final.png`(sha256 `a58f352e…`)为底,裁 [728,350,1248,1142] 放大 2 倍做单图指令编辑(q8-edit,40 步原生 cfg4,种子 20261126,指令 251 字、过重复块预检;记录 `_meta/S11-e1.*`)。引擎 03:22:11→03:26:03 成功。
  2. 缩回裁剪尺寸、14px 羽化贴回(q9-crop-apply,区域外逐位不变断言过)。
  3. 整图过 Gem②(种子 249306261=入库版同一个;Gem 段模板取自成图内嵌请求 `_meta/S11-app.request.json`;记录 `_meta/S11-fixgem.*`)。03:29:13→03:32:06 成功。
  4. 以入库版为底只贴那一框(q7-composite,24px 羽化,对齐平移 0,框外改动像素 0);后方探头小童的脸(编辑重画时肤色变深)一小框 [1158,610,1242,716] 从入库版恢复。
  5. 终版 `S11-final-boyfix.png`:q10-embed 写入内嵌请求件(底图那次生成,57 节点、全文 1172 字)与出处说明;q3-persist-prep 暂存为 `_dugu-regen/s11-regen-q1boyfix.png` 并过确定性核对(问题 0,内嵌全文==期望稿)。
- **放大复核**:男孩=头、颈、肩线、一条从破损袖口伸出的手臂、收束的腰身、袍子盖着的跪坐下身;独孤的手五指正常;小童脸与入库版一致;四边无可见接缝。对照图 `_v3-wip/q1-native/_compare/S11-before-after-full.png`、`S11-before-after-boy.png`。
- **与配方的唯一不同**:底图用入库版定稿而非一采图,所以 Gem② 是贴回之后才过。
- **过程两处自纠**:①编辑与 Gem 两步标签同名,Gem 请求件覆盖了编辑请求件(成图与收图已在覆盖前完成;编辑记录按同参数干跑重建)——入《作图错题集》E-01;②后台等待器用 `grep -vq` 判应用在驾,本机 grep 是 ugrep 包装、退出码反向,空转约 20 秒(未造成任何写入),改用落库工具自带的判据(`app_running_1126.py`)——入记忆档。
- **外部干扰(如实记)**:引擎 03:26:34 被别的会话的 Windows 部署重启,history 清空,成图按文件名从 output 取回(q9 增 `--view`);装机包 03:21:39 又被换过一次;03:40 起别的会话循环启动应用(带调试端口 9333)做自动化,落库须等应用不在驾的窗口。
- **落库(03:53:52 完成)**:试跑通过后,因别的会话循环启动应用,等到应用不在驾的空档实跑——S11「已入库」:新成图 `image-flow-1788002090504-be0p2z/gen-gen-1795636432670-s11regen-分镜-11-成图-dugu-final.png`(2048×1152,sha256 `4160768f…`),归档副本 `S11-dugu-final.png` 同步换新。镜引用、图工作流节点、素材条目、定稿全文、来源指纹、不过期——主会话独立读回核对逐项通过(含「框外与修前定稿逐位相同、框内确有改动」);e7-audit 19/19 OK;03:55 重跑落库工具,它自带的读回断言全过(退出码 0,本次零写入)。
- **落库途中两处工具修补**:①存盘在 03:45:30 被应用整体重写一遍(03:44 启动的实例打开项目,装的是 03:35 的新包),所有分片文件名的内容戳全变(素材库 `materials-2c6ae613`→`ca224207`;分镜本来就是 3 片,只是换了名——此处初稿写「由 2 片变 3 片」是没数就报,04:3x 复查时撤回),e9 与 e7-audit 里写死的素材库文件名失效——改为按现行分片解析(恰一个才准);核对过 S11 的镜记录(49 字段)、成图节点(13 字段)、参考节点指向迁移前后逐项相同。**04:01 存盘又被整体重写一次**(04:01:06 启动的带调试端口实例,04:01:17 全量写),S11 的入库经受住(e7-audit 19/19);02:17–02:44 应用也开着项目但存盘没有被写,04:07:53 启动的实例开了二十多分钟也没有重写——原因不知道,只记事实,不写成「新包每次打开都重写」。②e9 的「独孤参考节点恒指海报」是 11-25 上午的旧假设,背身镜(S09/S12/S13/S14/S15)当天下午已改指背面单格——断言与写回都改成「海报或背面单格都算对」(首次实跑在 S12 的读回断言处误报中断,S11 的写入本身完整,独立核对补验之后才修)。
- **收尾**:首帧总览已用新图重生成(旧版留 `首帧总览-19镜-1126-before-s11fix.png`);只读门检 G2/G3/G4 PASS、G1 仍等用户复看;主会话把 19 格按「人物身形完整」逐格复看一遍(每格放大到 840px 宽),未见第二处同类问题;草稿查看夹与中间件已清,入库件、留档件、对照图保留。
- **回退**:旧定稿 `q1-native/S11-dugu-final-before-boyfix-1126.png`(sha256 `a58f352e8606b2b8d7b0dfaf875435f7a00300c0c5214e3e21c3251f2d21e7b8`),另在 `_compare/S11-before-dugu-final.png`;存盘三个文件的备份 `.bak-s11dugu-1126`。

## 复查记录二(1126 04:28–04:5x,用户再问「确定没有其他问题了吗」)

- **S11 与存盘**:落库后 04:01 存盘又被应用整体重写一次(04:01:06 启动的带调试端口实例),S11 仍指新成图,e7-audit 19/19;装机包 04:04:43 再换,12 项修复面全在。
- **自纠一**:上一条汇报里「分镜由 2 片变 3 片」是推断;10-30 的清单备份里 chapter-001 就是 3 个分镜分片。已在上文与记忆档撤回。
- **自纠二(错题集没收全)**:首版取材只读了筛出来的约 65 份记忆档,就报了「八类 76 条」。这次用脚本把筛出的 127 份作图相关档减去已读的,剩 47 份逐份看摘要、沾边的读完,另读退役备份 21 份;补入 25 条、给 18 条旧条目补战例,现 101 条;条数与补记分布由脚本核对一致。新补的分量重的几条:设定卡参考图用素体定妆被用户推翻(B-07)、负面词从未参与采样(C-11)、文字约束手物接触九轮失败(E-08)、只更新一侧资产库(G-16)、断言用户「没做过」(H-07)、缺省画幅值冒充意图(G-19)、点名交付物漏做(G-20)。补记初稿里的数又写错两次(20 实为 22、19 实为 18),都是脚本数出来才改对。
- **自纠三(门检脚本落后于新规则)**:主干 `759ab6c3`(1125 用户令,04:32 提交)加了分镜图人审硬门——未过人审的镜不能出视频,全部出视频入口都拦,人审只能用户本人点。门检脚本 G1 只认 `--first-frames-approved`,不知道这道门,会报全过而应用点不动。已补:G1 加机检人审门(应用侧 `storyboard-image-review-gate.ts` 的只读镜像:已批准、单次出现已确认、指纹与盘上图片字节一致;缺省查试发镜,`--all-shots` 查 19 镜)。动前做了影响面分析(索引 0 调用方,全文检索 0 处引用);改后实跑:带旗标运行 G1 仍 FAIL 于「人审门未过:S08(待审)」,G2/G3/G4 PASS;`--all-shots` 报 19/19 未审;镜像函数 8 例自测(放行 1、拦截 7)全符合预期。**已提交 `f38a4ed5`**(05:51,用户令「提交」)。
- **现状读数(05:2x 更正)**:19 镜 `imageReview` 均无记录;装机包 **05:21:51 又换过一次,已带上人审门**(渲染包里「必须逐镜人审」1 处、「未通过人审」6 处、「具名角色各只出现一次」3 处),本任务 12 项修复面在同一包里仍全在——「要等下次打包才生效」作废,不必再请用户下令打包。prd.md 的 AC10 下另有复核员追加的两条只读门检记录与一条用户答复(S08 当前图作为首帧已获用户接受,仅覆盖 S08),是别的会话写的,未改动。
- **人审入口(读源码 `VisualContinuityReviewPanel.tsx` 与装机包得)**:工作台「分镜视觉连续性人工审核」面板 →「图片人审(未通过不能出视频)」一栏 → 勾「具名角色各只出现一次(重复人物门)」→ 点「通过人审」(不勾则按钮灰);通过后自动跳到下一镜待审的;「驳回图片」要填原因。出视频的入口(`use-storyboard-h3-video-batch.ts`、`chapter-auto-video.ts`)只认这一处人审,面板里另一套连续性审核(`visualReview`)不拦视频。
- **修复面在今日多次提交/回滚之后仍完好**:主干 `530889e1` 上七处关键代码逐处在位(`476e5b10`、`606bbbf9`、`24189f5d`、`cca5200b` 都在祖先链);按项目命令 `npm test -- <路径>` 复跑 5 个文件 151 条全过,`test_uploads.py` 8 条过。
- **一处自纠(测试命令)**:我先裸跑 `npx vitest run`,没带项目的 `--config frontend/config/vite.config.ts`,路径别名解析不了,4 个文件报「找不到 `@/lib/…`」、0 条测试在跑——是假红。看输出里「(0 test)」才识破,换项目命令后全绿。
- **提交(05:30 与 05:51,用户令「提交」)**:`1908697d` docs(comfyui-kb)——错题集、文档中心登记行、与 12 篇互链(3 件,+861);`f38a4ed5` fix(campaigns)——门检脚本 G1 补机检人审门(1 件,+59/−1)。两笔都走 `commit_gate.sh`(显式清单、暂存区双向对账、提交后抽验入库文件集),预提交 typecheck / eslint / design-lint 全绿;提交前图谱变更分析=受影响执行流 0、风险低。两笔之间有别的会话的 `9c1e34c3`(SenseNova 模板入库),不相干。
- **人审入口补正(读 `workflow-tabs.ts`、`WorkbenchTab.tsx` 得)**:页签在界面上叫「视频工作台」,面板无条件显示。

## S08 双手局部修件(1126 06:0x–07:4x,用户看 S08 缩略图问「手没问题吗」)

- **开箱核实(原图 8 倍裁切逐指看)**:人物右手(画面左)=拇指+3 指+残尖、小指缺失;人物左手(画面右)=下方三指粘成桨状、指甲只是表面装饰线。底账原文对双手的要求=「双手掌心向上摊开,指节绷起,手指微蜷,掌纹与指腹老茧清晰」「右腕一圈旧链痕」;台词正以「这双手」为主体。首帧带病手,人审先别点。
- **第一轮(S08-h1 右手/S08-h2 左手)**:各裁方块放大 2 倍单图指令编辑(h2 以修好 h1 的图为底,q9 增 `--base` 参数),贴回→整图 Gem②(种子 1555583308=入库版同一个)→只贴两块。结果:右手一轮过(拇指+四指,链痕保留);左手结构改善但三指仍粘连——12 倍放大核实,用户判定「还是有问题」。
- **第二轮(S08-h3,只修左手)**:指令换具体画法——点名「把粘住的中指无名指小指逐根分开/指缝里露出后方棕灰腰带袍面/每根手指完整闭合外轮廓线」,拇指食指写明保持原样,种子 20261128。**真分开了**(逐指出图放大核)。插曲:初稿半角标点被干跑拦下,改全角才发车。
- **收尾**:整图 Gem②(第二轮,种子同)→只贴左手方块→候选 `q1-native/S08-final-handfix.png`(内嵌底图请求件与三轮编辑出处;q10 过)。验证:两方块外与入库版逐位相同(0 改动)、接缝无断指。对照图 `_compare` 见 apps/output/ch001-first-frame-preview/(S08-左手/双手/整图-修前修后)。
- **落库**:用户认可后,q3 暂存(`s08-regen-q1handfix.png`)+确定性核对过+e9 试跑过(可入库,参考节点不动);应用在驾,后台等待器守「应用不在驾」窗口自动实跑。结果见下方补注。〔07:46 补注〕用户令「你退就行了」→ osascript 优雅退出(等价正常退出)→ 等待器 4 秒内实跑:**S08 已入库**(07:46:47,新成图 `image-flow-1794714270765-bxde78/gen-gen-1795650407754-s08regen-分镜-8-成图-dugu-final.png`,sha256 `f1e6df33…`,参考节点 0/0);独立读回 12 项核对全过(含方块外与修前逐位相同);e7-audit 19/19;总览已重生成(旧版留 `首帧总览-19镜-1126-before-s08fix.png`);应用已重新打开(用户授权退出+重开)。存盘三件备份 `.bak-s08dugu-1126` 在册。人审等待器已重起——等用户对新 S08 点人审通过。
- **回退**:`q1-native/S08-before-handfix-1126.png`(sha256 `14688417f113d89d…` 与入库版同字节)+ e9 的 `.bak-s08handfix-1126` 三件。
- **经验入册**:「五指分开」抽象要求压不住→点名逐根分开+指缝露出具体背景物(入错题集 C-07 表);半角标点自查前置(入 E-01);q9 增 `--base` 支持连环修。
- **你的应用实例的本地服务会被别的实例挤掉(读 `image-gen-runtime-controller.ts` 定谳)**:本地生图服务固定用 17595 端口;任何应用实例启动时若健康检查不通,就对该端口上命令行含 `image_gen.main` 的进程发终止信号(`reclaimOrphanSidecarPort`)。05:27:26 别的会话启动了一个隔离测试实例(开发构建、独立数据目录、调试端口 9361),一秒后你的实例(05:24:30 启动,带人审门的 05:21 包)的本地服务就退出了。影响:人审不受影响(读图走主进程内部通道);出视频等要用到本地服务的功能,你的实例会在下次需要时由 `setup()` 自动把服务拉起来。风险:发车那十几分钟里若别的会话再启动测试实例,你的本地服务会再次被杀,轮询就断了——发车前我先核有没有别的实例在跑。
- **存盘被整体重写**:03:45、04:01 两次,都发生在别的会话带调试端口启动应用期间;02:17–02:44 应用也开着项目但存盘没被写,04:07:53 启动的实例开了二十多分钟也没重写。原因不知道,只记事实。

## 回滚点

| 从哪一步起有外部状态变化 | 怎么退 |
|---|---|
| Task 4 Step 4(引擎里落了探针文件) | Step 5 当场删;没删干净的话按精确文件名删 |
| Task 6 Step 1(覆盖安装) | 重新用上一版安装包覆盖安装;本仓不保留旧包的话由用户定 |
| Task 7 Step 3(写资产库与分片) | 用 `assets.db.bak-refnode1125-*` 还原数据库,删新增的图与缩略图;分片用 `.bak-refnode1125-*` 还原 |
| Task 8 Step 3(删引擎文件) | **不可逆**;丢失的只是缩略图的历史版本,当前版本可由 App 打开画布时重新上传 |
| Task 10(出视频) | 对不满意的那一镜重生成;不动图 |

## 计划自查(写完计划后主控已做一遍)

- 需求与验收映射:R1→Task 1、R2→Task 7、R3→Task 2、R4→Task 3、R5→Task 4、R6→Task 8、R7→Task 9、R8→Task 10;AC1–AC13 见上方对照表。
- 占位符:四个新建脚本给了行为契约与预期输出,没有「适当处理」「类似上面」;脚本正文留给实现员按契约写(属于本计划要创建的文件,不是占位)。
- 路径:本档引用的现有文件 1125 都在盘上;四个脚本标明为新建。
- 命令:npm 别名以 `apps/package.json` 为准(`test`、`test:related`、`test:py`、`typecheck`、`verify:installed`、`lint:scripts`、`test:all`)。
- 范围:没有顺手重构;`storyboard-canonical-context.ts:485-493` 那段第九刀的陈旧注释不在本任务范围,不动。

## 收官台账(1203 归档)

用户 1203 令「相关做完的内容，就给我归档吧」。归档前把当时 33 个未勾步骤逐个对证据,结论分四类;归档时 61 行已勾、8 行未勾(都标了「候令」)。同晚用户把这 8 条逐条过审(第 1–5 条依次答 A,第 6 条知悉),全部结案,现 69 行全勾;逐条理由见各行行内注。

| 类 | 步骤 | 依据 |
|---|---|---|
| 当时做过、正文漏勾 | Task 0 Step 1–6、Task 7 Step 1–5、Task 9 Step 1–2、Task 11 Step 6、检查点 Human review | 检查点 Pre-change、工作流 `dwfrun-c1168402`(11-25 07:38 完成,37 步全落)的已验证清单与结果项、prd AC3/AC9 执行证据;归档日复跑读数见各步行内注 |
| 移交后由接手方做完 | Task 10 Step 3–8 | `11-28-ch001-video-campaign`(已归档 2026-12);AC11/AC12 的时长容差一项按字面未达,按其帧数判据裁定与用户 1203 成片验收结案 |
| 做过但没按原步全过 | Task 6 Step 1–3、Task 11 Step 3 | 行内注:`verify:installed` 的装机冒烟子步被守卫拒跑;六道门没出检查员格式报告 |
| 没做,同晚逐条过审后全部结案 | Task 6 Step 4、5、6(真应用人审):用户裁定不做;Task 11 Step 1(`test:all` 整门):免;Step 4(规范沉淀判断):不写;Step 2(主提交前图谱分析)与检查点 RED(Task 3/4 一段):补不了,用户知悉;检查点 Full-scope verification:随前两项结案 | 用户 1203 逐条答复,理由见各行行内注 |

归档日其它读数:

- 修复面在 HEAD(`c013eed7b`):`476e5b10`、`606bbbf9`、`cca5200b`、`24189f5d`、`759ab6c3`、`9c20e3331`、`1908697d`、`f38a4ed5` 都在祖先链;修复面 8 个文件工作树与 HEAD 一致;标志逐数——拒发文案 2 件、`isSinglePoseAssetImageName` 3 件、`shotPreviewNameForId` 2 件、`storyboard-slot-pose-crop-failed` 1 件、`storyboard-slot-reconciliation` 1 件、旧磁贴名拼镜号形态 0;四个运维脚本在 HEAD。
- 工作流 run 链终态:`dwfrun-630479a7` 完成(停在开工门)→ `dwfrun-87841e52` 被取代 → `dwfrun-c1168402` 完成(37 步全落,交付物「ch-001 四件老账执行报告」);没有可续跑的 run。
- 运行时产物 `apps/output/engine-input-cleanup-1125/numbered-copies.json` 已不在盘(今日清理回执零命中,盘上与备份夹都没找到副本),`task.py analyze` 因此报「文件缺失」退出 1;清单的 SHA256 与数量在 prd AC8 在册。
- 原文两处笔误,未改原文只在此记:Task 6 Step 5 写的「风险 K4」所指实为 K3;Task 7 Step 4 读回命令的 `store/assets/` 前缀应为 `store/assets/files/`。
