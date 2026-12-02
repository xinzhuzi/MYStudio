# 第三期九裁点·1202 用户正式裁定记录(decisions-1202)

> **本件只增不改。** 同目录的 `prd.md`、`task.json` 有别的会话未提交的改动(2026-12-02 12:32 `git status --porcelain` 显示两行 ` M`),按纪律不动它们——1202 的裁定记在这件新建文件里,不回写那两件,也不跟施工账争真源。
> 立档:2026-12-02 12:3x,W1 立档员。行号是立档时的工作树行号(`prd.md` 在途,行号可能再漂,以内容为准)。
> 八项裁定的完整原话与含义记在新任务档 `/Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/12-02-installed-smoke-four-issues/prd.md` §4.1;本件只管第 4 项。

## 1. 用户原话(2026-12-02)

> 「1: 现在的正式片更好! 2 不动; 3 第四期工作台 不用你管;4 全按建议; 5 查; 6 做;7做; 8 暂时先不做,记录下,后续做; 先想计划,再执行」

与本件有关的是 **「4 全按建议」**:第三期(任务目录 `/Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/12-01-stage-canvas-phase3-migration`)的九个裁点 U-P1–U-P9,**全部按其 `prd.md` 裁点表「建议」列执行**。

## 2. 九裁点落定值

| 裁点 | 要裁的事 | **1202 落定** | `prd.md`「建议」列原文 | `prd.md` 行 |
| --- | --- | --- | --- | --- |
| U-P1 | 铺满表渲染载体与列集(T1) | **①** 自绘真表(`<table>` + sticky 首列 + 点击排序),列集 = 引擎 shot_detail 16 列 | 「①(16 列)」 | 125 |
| U-P2 | 整章取数面(T1) | **②** 新增整章 16 列聚合(纯函数聚合 `_shot_columns` + 旁挂新 GET 路由) | 「随 U-P1:落①(16 列)则取②;落③(10 字段)则取①」——U-P1 落①,故取② | 126 |
| U-P3 | A 方案(节点内真表)是否翻 C7(T1) | **①** 不翻,C7 维持 | 「①」 | 127 |
| U-P4 | 紧凑列表「画面首句完整可见」验收量法口径(T1) | **①** 以实渲染路径量(样本正文控制在 `STAGE_MEASURE_HTML_LIMIT` 10 万字符内,DOM 实测首句无截断;另补一条超限回落态点验) | 「①」 | 128 |
| U-P5 | 审核 kind 的去重豁免与「仅本人点击」保真形态(T2) | **①** 新 kind 进 `ALLOWED_KINDS` 且进 `DEDUPE_EXEMPT_KINDS`;宿主 handler 唯一映射到既有 `reviewStoryboardImage` | 「①」 | 129 |
| U-P6 | 人审态的写入口、磁贴态来源与「一眼可辨」载体(T2) | **全①** 写入口复用 `reviewStoryboardImage`;磁贴态吃 5 秒快照的 `humanApproved`;载体 = 磁贴独立人审角标 + 详情浮层人审条 | 「全按①」 | 130 |
| U-P7 | 对比件方案(T2) | **①** 浮层内嵌读 `mediaRef`(新 DOM 对比件,零引擎写入) | 「①」 | 131 |
| U-P8 | R7 编辑保存通道与 scriptPlan 审计(T3) | **①** 暂存 + `saveId` + 可等待动作,审计照拦 | 「①(含审计照拦)」 | 132 |
| U-P9 | Python 新测试落点与域门(T1/T2) | **②** Verification 补 engines 域门 | 「②」 | 133 |

## 3. 与已有记录的关系(三处是同一口径)

1. **`prd.md:221` 已记 1201 22:30 的同口径裁定。** 立档时这一行在别的会话的在途改动里——`git show dc22be089:.trellis/tasks/12-01-stage-canvas-phase3-migration/prd.md | grep -c '1201 22:30'` 输出 `0`,工作树里在第 221 行。原文:

   > - [x] 用户裁 U-P1–U-P9(未裁对应阶段不开工)。——1201 22:30 用户令「你给我继续做完」(前一轮已列九点建议并请其「全按建议」或指出改动),按全按建议值落定:U-P1①(16 列)/U-P2②/U-P3①/U-P4①/U-P5①/U-P6 全①/U-P7①/U-P8①/U-P9②。

   与本件 §2 逐项相同。
2. **T1 已按裁点值落地。** 提交 `7b426defc79be5e61ec3e830d7ecc5f25248e1db`(2026-12-02 11:49:56 +0800),标题里写着「裁定值 U-P1①/U-P2②/U-P3①/U-P4①」:

   > feat(stage-ui): 第三期 T1——分镜表「详情」=画布内铺满真表格(整章 16 列一次取+全列横滚+首列冻结+表头排序+左表右详情)+紧凑列表画面首句去截断(R5;裁定值 U-P1①/U-P2②/U-P3①/U-P4①)

3. **所以本件只是 1202 的正式复述**:不改 `prd.md`/`task.json`,不改任何代码,不跟施工账争真源。将来若有人问「九裁点是谁、什么时候定的」,答案有两处——1201 22:30(第一次,记在 `prd.md`)与 1202(用户再次明示「4 全按建议」,记在本件)。

## 4. 立档时核对过什么(全部只读)

- 读 `prd.md:121-133`:「待用户裁定点(U-P1–U-P9;未裁对应阶段不开工)」的裁点表九行在位(125–133),「建议」列原文见 §2。
- `git -C /Users/zhengbingjin/Project/Github/MYStudio log -1 --format='%H%n%s' 7b426defc` 与 `git log -1 --format='%h %ci' 7b426defc` → 见 §3 第 2 条。
- `git -C /Users/zhengbingjin/Project/Github/MYStudio status --porcelain -- .trellis/tasks/12-01-stage-canvas-phase3-migration` → 两行 ` M`(`prd.md`、`task.json`)。
- 写本件之前 `ls` 确认同目录没有 `decisions-1202.md`(新建,不覆盖任何东西)。
- **入库提醒**:本件落在被 `.gitignore:135`(那一条是 `.trellis`)忽略的目录里,`git status` 看不到它(`git status --porcelain --ignored` 显示 `!!`),要入库得 `git add -f`。同目录已有的 `prd.md`/`task.json` 能显示状态,是因为它们早被跟踪。立档员不做任何提交。
