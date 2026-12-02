# 归档前置检查(1201 23:4x;B `12-01-video-review-gate` + 父 `12-01-ch001-issues-rootfix`)

> 归档门规矩:候用户亲验的任务留 active 等亲验后再归。本役唯一候亲验项=AC3「用户亲眼看过」(截图在 `research/live-fire-1201/shots/`)。
> 用户过目后回「归档」即按文末命令执行;如有异议,先撤 AC3 的勾。

## A1–A5

| 门 | 读数 | 结论 |
| --- | --- | --- |
| A1 同域在途且共享产物 | 共享工作树脏件全部属他会话:第四期 P5a(`ComfyCanvasStudio.*`、`NativeRemotionStudioHost.tsx`、`WorkbenchTab` 相关、`studio/index.tsx` 的 useEffect 重水合 hunk)、分镜预览版本化在途(`storyboard-overview-comfy.*` 的 `previewVersion/shotPreviewVersion`,其测试未跟上=当前 tsc 红)、引擎侧(`engine_manager.py`、`plugin_manager.py`、`windows_process_identity.py`)。与本役共享产物的只有 `studio/index.tsx`(B 的三小处已按 hunk 单独暂存提交,不裹挟 P5a) | 归属清楚,**不阻归档** |
| A2 他链在途件处置 | 报告不动、不裹挟 | — |
| A3 本任务档被他人写 | 两任务目录 `git ls-files`=0(未入库),盘上只本会话写过 | 过 |
| A4 产物已提交 | B 主体 `c85844df6`(已随 49d5e9dc0 之前推到 GitHub);**B 第七入口 3 件+`studio/index.tsx` 三小处=23:2x 发现只在工作树**,23:36–23:38 共享树 tsc 转绿后已经提交门补提交并推送:**`ab0a5a3f0`**(4 文件)+**`61cfd2e11`**(`studio/index.tsx` 的 B 三小处,按 hunk 暂存);origin/main=61cfd2e11;`git diff HEAD -- apps/frontend/lib/comfyui/storyboard/daoyan-video-import.ts` 为空 | **候补提交落地** |
| A5 验收矩阵 | B 12/12 勾;父 7/7 勾;implement.md 实弹节 L6 未勾(如实:UI 实弹未做成,依据=代码剥离+单测 3/3+重启重存盘不变;待在配好模型的环境补一次真实通用编辑) | 过(L6 已在 prd AC10 注里如实写明) |
| Target Acceptance | 装机版(Mac asar 21:00)UI 全链已验;Windows 装机版(22:07 asar,同提交构建)UI 链未亲验(CDP 评估崩渲染进程,见 prd AC11 注) | 如实 |
| 用户亲眼 | AC3 候用户过目截图 | **候** |

## 归档命令(过目后执行;顺序=B 先、父后)

```bash
cd /Users/zhengbingjin/Project/Github/MYStudio
# 0) 前提:补提交已落地、共享树类型检查绿(pre-commit 钩子会跑)
git log --oneline -3 && git diff --stat HEAD -- apps/frontend/lib/comfyui/storyboard/daoyan-video-import.ts
# 1) 校验
python3 ./.trellis/scripts/task.py validate 12-01-video-review-gate
python3 ./.trellis/scripts/task.py validate 12-01-ch001-issues-rootfix
# 2) 归档(移动不提交;.trellis 恒 gitignore)
python3 ./.trellis/scripts/task.py archive 12-01-video-review-gate --no-commit --skip-branch-validation
python3 ./.trellis/scripts/task.py archive 12-01-ch001-issues-rootfix --no-commit --skip-branch-validation
# 3) 入库:两目录此前 0 件在库,整目录 -f 入库前先核无沙盒(本役两目录 5.3M+124K,无 node_modules)
find .trellis/tasks/archive/2026-12/12-01-video-review-gate .trellis/tasks/archive/2026-12/12-01-ch001-issues-rootfix -name node_modules -o -name '*.pyc'
git add -f .trellis/tasks/archive/2026-12/12-01-video-review-gate .trellis/tasks/archive/2026-12/12-01-ch001-issues-rootfix
git diff --cached --name-status | head -60   # 应全为 A(新增),件数=盘上件数
git commit -m "chore(task): archive 12-01-video-review-gate + 12-01-ch001-issues-rootfix —— 视频出片候选门 12/12(装机版 UI 全链在官方冒烟克隆执行;L6 如实未做 UI 实弹)+ 总纲 7/7(新发现 N1–N6 候裁)"
```

归档后:父任务 prd「执行中新发现」N1/N2/N5/N6 另立任务与否由用户裁;`MEMORY.md` 对应行改为已归档。
