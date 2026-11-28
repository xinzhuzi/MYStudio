# 引擎 my-nodes 真源=装机 Resources:同步回写机理与 md5 基线(2026-11-28 晚,真机操作员轮)

> 结论:想 让引擎跑仓库已提交版(N1/N2/B4/M4/R3 修复),**唯一稳健路径=更新装机 Resources**(热覆盖 `backend/comfyui/my_nodes` 种子或整包 `build-mac.sh`),再让引擎拉起时的补同步自然投递。直接 rsync 仓库→引擎家必被回写,「同步了也白同步」。用户已裁(本轮上报回执):**B,一步打包到位**;AC5–AC8 真机复验并到装机后轮,装机后轮用本文基线对照。

## 1. 真源与回写机理(代码依据)

- 引擎侧 `custom_nodes/my-nodes` 的真源=**sidecar 装机位** `my_source_dir()`(`apps/backend/comfyui/plugin_manager.py:1728-1729`,= `Path(__file__).parent/my_nodes`,sidecar 从 `/Applications/漫影工作室.app/Contents/Resources/backend/...` 起,无任何重定向口)。
- `EngineManager.start_sync` 在**快路径/收编/spawn 之前**无条件跑漂移补同步:`engine_manager.py:1870-1878`(`my_nodes_drifted()` 真→`sync_my_nodes()`,注释明言「spawn/收编前补同步」)。即:App 打开画布触发引擎拉起/收编时,凡引擎家与 Resources 不一致,一律以 Resources 覆盖引擎家(暂存换入,`plugin_manager.py:1736` 起)。
- `my_nodes_drifted()`(`plugin_manager.py:1808-1834`):逐件 md5 对比 Resources↔引擎家,tests/`__pycache__`/`.pyc` 不计;失配即整树重投。
- 手工直启引擎也躲不开:收编路径同样先过该补同步块;且令牌失配的孤儿引擎会被「停旧再 spawn」(`engine_manager.py:1835-1836`)。
- 因此本任务 implement.md 阶段 3.5 的「POST /comfy/my/sync 或 rsync 到 /comfy/my/status 的 target」两选项,在「装机包旧于仓库 HEAD」的现场都达不成「引擎=仓库已提交版」:POST 只推 Resources 旧版;rsync 会在下次引擎拉起时被回写。implement.md 5.8(热覆盖 Resources 或 build-mac.sh,候用户令)才是正路。

## 2. md5 基线(2026-11-28 晚实测;装机后轮对照用)

实测命令(仓库根):`git show HEAD:apps/backend/comfyui/my_nodes/<f> | md5 -q`、`md5 -q <各处路径>`。

| 件 | 仓库 HEAD(=工作树,git 干净) | 装机 Resources(12:43 旧包) | 引擎家 custom_nodes/my-nodes |
|---|---|---|---|
| `web/stage-ui/detail.js` | `70fcb604f4b30922bfde94a6f18f0d50` | `7d3a59c846f1d69ead47a38de4f9d261` | `7d3a59c846f1d69ead47a38de4f9d261` |
| `web/stage-node.js` | `8b6dcf2c5d4bede78fcf80f03837b255` | `ea05a8db7c08ad9ab9d547672cf3fa7a` | `ea05a8db7c08ad9ab9d547672cf3fa7a` |

- 引擎家=Resources(旧包已同步态);`GET /comfy/my/status` 原文:`source=/Applications/漫影工作室.app/Contents/Resources/backend/comfyui/my_nodes`、`target=/Users/zhengbingjin/Project/IP/漫影工作室/comfyui/ComfyUI/custom_nodes/my-nodes`、`synced=true`。
- **装机后对照判据**:新包 Resources 两件 md5 应=仓库 HEAD(`70fcb604…`/`8b6dcf2c…`);引擎随首次拉起回写为新版(引擎家 md5=Resources md5)。任一不等=装机或回写链有断点。

## 3. 本轮现场快照(只读探查,零改动)

- 用户在机:`ioreg -c IOHIDSystem` HIDIdleTime=0 秒;用户 App 实例 pid 68514 在跑(sidecar 17595);无他会话批量任务(`pgrep fire.py|sheet_direct_driver|/tmp/ui_test|start_sidecar|h3_matrix_driver` 空)。
- 引擎=本地、**已停**:`GET /comfy/engine/status` → `state=stopped、running=false、port=17001、installDir=/Users/zhengbingjin/Project/IP/漫影工作室/comfyui`;队列自然双空(引擎未起,无在跑/待跑)。
- 本轮未执行任何 rsync/同步/引擎重启/自起实例;用户实例与引擎家保持原样。AC5–AC8 复验并到装机后轮(用户裁定 B)。
