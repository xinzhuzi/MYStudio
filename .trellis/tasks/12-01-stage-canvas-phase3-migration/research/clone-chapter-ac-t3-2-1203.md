# AC-T3-2 克隆量法(1203):未量——前置「用户仍离开机器」不满足

- 探测窗:2026-12-03 12:20:15 → 12:31:03(CST),约 11 分钟。全程只读探测:**未起实例、未建克隆、零界面操作、未写 Mac 存盘、未删任何文件**。
- 结论:**未量**。按令「用户回机(空闲不足 120 秒)立即收摊、把没量的写未量」(步骤 0「任一不满足即收工报未量」),步骤 1–5 一步没走。
- 原始输出:`evidence-r4-1203/clone-chapter-ac-t3-2-1203-precondition.txt`(本目录下,156 行;先 `wc -l` 再读全)。

## 步骤 0 前置逐条

| # | 前置 | 跑的命令 | 实测 | 判定 |
|---|---|---|---|---|
| 1 | 外接盘在位 | `ls -ld "/Volumes/郑冰津/MA/快照/"` | `drwx------ 1 zhengbingjin staff 131072 Dec 3 12:12`(目录在) | 满足 |
| 2 | audit 自洽(记作基线) | `python3 -I -B apps/build/scripts/store_snapshot_guard.py audit` | 跑了两次(12:24:29、12:25),输出逐字相同:存盘 `/Users/zhengbingjin/Project/IP/MA/store/studio-workflow`,应用未在驾;对照快照 `/Volumes/郑冰津/MA/快照/20261203-121028-p3-1203-r4-pre`;清单登记 12404 / 盘上实际 12404 / 登记了但文件不在 0 / 盘上有但未登记 0;结论一致;`AUDIT_EXIT=0` | 满足 |
| 3 | Mac 引擎队列空闲 | manifest 现查 `grep -o '"port": *[0-9]*' <引擎家>/manifest.json` → `"port": 17001`;`curl -s -m 3 -o /dev/null http://127.0.0.1:17001/queue`;`lsof -nP -iTCP:17001 -sTCP:LISTEN` | curl exit 7(连接被拒),lsof 0 行 → 引擎没在听,无队列任务可查 | 满足(引擎当时未起) |
| 4 | 用户仍离开机器 | `ioreg -c IOHIDSystem \| grep -o '"HIDIdleTime" = [0-9]*'`(单位纳秒),约 12:20:16–12:31:03 共 47 次 | 全部落在 0.031–9.110 秒,无一次到 120 秒 | **不满足** |

`audit` 子命令只读(`store_snapshot_guard.py:168` 文档串「只读核对」;`:275-302` `cmd_audit` 内无写盘调用),所以收工前照跑基线不违反「不写存盘」。

## 「用户在机」的证据

- 空闲读数:首探 0.057 秒;12:20:44–12:21:02 十次 0.050–1.449 秒;12:22:40–12:22:50 六次 0.059–2.534 秒;12:24:30–12:24:34 三次 0.328–2.378 秒;12:25:27–12:25:50 十二次 0.133–9.110 秒;12:27:55–12:29:03 十三次 0.031–0.774 秒;12:30:49、12:31:03 两次均 0.172 秒。
- 活动来源:`pmset -g assertions` 的 `UserIsActive … com.apple.iohideventsystem.queue.tickle` 断言点名设备——落盘的 5 次(12:28:55–12:29:03)全是 `service:AppleUserHIDEventService product:G502 X eventType:17`,12:25 那次也是它;未落盘的 8 次(12:27:55–12:28:09)里 7 次是它、1 次(12:28:01)是 `serviceID:100001133 … product:USB Keyboard eventType:3`。即活跃源是实体键鼠(一只 G502 X 鼠标、一把 USB 键盘),不是本役——本役全程只跑 shell,没发过任何输入事件。eventType 数字对应的类型名没在本机核到(SDK 里没找到 `IOHIDEventTypes.h`),不硬写。
- 排除项(只数不碰):漫影主进程 0 个;`run-visible-workflow|install-and-smoke|build-mac` 脚本 0 个;`cliclick|Hammerspoon|BetterTouchTool|Karabiner` 0 个;9000–9999 段监听只有 `Google pid=51242 127.0.0.1:9222`(Chrome for Testing,别的会话的,没碰),9333 / 9777 / 9888 不在监听。(首次查端口用的 awk 正则带 `\b`,BSD awk 不认、恒无命中,已作废重查;重查命令与输出在原始输出件末尾。)
- 同机并行会话(未碰):ChatGPT/Codex app-server(pid 88431)名下有数十个 `cua_node/bin/node_repl --require-browser-access`,12:07–12:25 间新起十余个;别的 zcode 会话有 `sleep` 等待环。它们不是采样瞬间点名的活跃源,是否另有贡献未量。

## 没做的(全部未量)

AC-T3-2 全链:留克隆冒烟(步骤 1)、起装机版后台实例(步骤 2)、进克隆项目→工作台→分镜表「编辑」浮层改一字→保存→读状态行→复原→再保存→读状态行(步骤 3)、保存前后真存盘清单 sha256 与 audit 对拍(步骤 4)、退实例删克隆(步骤 5)。无截图、无屏上原文、无耗时。

## 收摊

无实例可退、无克隆可删(`ls -ld "$TMPDIR"mystudio-project-workflow-run-*` → `no matches found`);Mac 存盘零写入;步骤 4 的「保存前后对拍」没走到,只有基线 audit 两次,均一致。

## 重派提示

- 等键鼠空闲 ≥120 秒的窗口再派;探测一条:`ioreg -c IOHIDSystem | grep -o '"HIDIdleTime" = [0-9]*'`,要 ≥120000000000 才动手。
- 本轮前置 1–3 都满足,引擎当时未起——重派时进克隆项目前要先起引擎(1202 定谳:引擎不在时落分镜阶段页会刮 400 风暴)。
