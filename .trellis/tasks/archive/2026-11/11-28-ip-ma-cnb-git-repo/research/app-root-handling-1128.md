# 应用如何对待项目根目录(2026-11-28 读码核实)

> 问题:在 `/Users/zhengbingjin/Project/IP/MA/` 根下新增 `.git/`(隐藏文件夹)与 `.gitignore`、`.gitattributes`(两个点文件)后,漫影工作室会不会把它们当成异常?
> 方法:GitNexus 语义检索定位 → 主代理逐处读原文。下面的行号都是读到的真实行号。

## 结论

**没有发现任何会把根目录下陌生文件夹当垃圾清掉的逻辑。** `.git/` 对应用不可见;两个点文件会以「其他文件」身份进入工件清单。另有两个副作用(项目搬迁/复制项目会连 `.git` 一起搬),不影响数据安全。

## 逐处证据

| 场景 | 位置 | 行为 | 对 `.git` / 点文件的影响 |
|---|---|---|---|
| 工件清单扫描 | `apps/frontend/electron/artifacts/inventory-decode.ts:18-79`(`scanProjectFiles`) | 从项目根递归扫;`:42` 跳过 `.DS_Store`;`:53` **跳过所有以点开头的文件夹**与 `node_modules`;文件不跳(按后缀分 json / backup / media / other) | `.git/` 不进清单;`.gitignore`、`.gitattributes` 会以 `other` 类文件进清单 |
| 界面文件列表 | `apps/frontend/electron/ipc/files/project-file-ipc.ts:260` | 列目录时跳过所有以点开头的条目 | 不可见 |
| 根目录 README 自愈 | `apps/frontend/electron/storage/studio-workflow-store-io.ts:210-212` | 只校验并修复三个固定 README(分片目录、项目根、backups) | 不涉及 |
| 清孤儿(应用界面存盘) | `apps/frontend/lib/storage/storage-project-sharded.ts:517-532` | 在分片目录内用 listDirs/listKeys 嵌套扫描,未登记分片改名挪进 `backups/store/shard-trash/<时间戳>/` | **只管 `store/studio-workflow/`**,根目录不在管辖内 |
| 清孤儿(命令行写回) | `apps/frontend/electron/storage/studio-workflow-store-io.ts:161-187` | 从 `shardDir` 起递归;`:186` 用 `path.resolve(dirPath) !== path.resolve(shardDir)` 守住根 | 同上 |
| 清缓存 | `apps/frontend/electron/storage/storage-manager.ts:159-163`、`:184-206` | 只作用于 Electron 的 `Cache` / `Code Cache` / `GPUCache`(userData 下) | 不涉及 |
| 数据目录校验与计数 | `apps/frontend/electron/storage/storage-manager.ts:290-325` | 只看 `projects/`、`media/`、`skills/`、`assets/` 四个固定子目录 | 不涉及 |
| **项目搬迁** | `apps/frontend/electron/storage/project-move-engine.ts:95-116`(`collectFileEntries`) | 递归收集项目目录下全部文件与符号链接,**没有任何跳过规则**(文件内检索 skip / exclude / ignore / node_modules 无命中) | 会把 `.git/`(约 15 GB)原样搬到新位置——更慢、目标盘要多占一份,历史随项目走 |
| **复制项目** | `apps/frontend/components/dashboard-project-lifecycle.ts:88-125` → `apps/frontend/electron/ipc/projects/project-folder-ipc.ts:219` | 在源目录旁新建副本文件夹,`readdirSync` 整目录复制,**没有跳过规则** | 副本会带一份 `.git/`,其远端地址与凭据指向同一个远端仓库 |

无关项:`apps/build/scripts/project-path-governance.mjs` 管的是**代码仓库**根目录的清理白名单,与数据家无关。

## 由证据定下的两条规矩

1. **只有 Mac 正规库这一份推送。**「复制项目」和「项目搬迁」都会带走 `.git/`,所以同步工具每次推送前必须核对工作目录就是登记的那个正规路径,不是就拒绝推送。
2. **工件清单多两条「其他文件」属于已知现象**,推送后在应用里看一眼并记录实测表现即可,不算故障。
