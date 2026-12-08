# AICG3D 资料快照（2026-12-07）

来源：B 站 UP 主 AICG3D（声明视频 BV1QJkDzSEPy）站内资源，站点 `www.aigcsi.cn`，代码 / 工作流真源为 GitHub 账号 [`JGRFW`](https://github.com/JGRFW)（两个插件仓，许可证不同：`comfyui-AICG3D` 为 GPL-3.0，`comfyui-AICG3D-CSR` 为 MIT；2026-12-09 经 GitHub 仓库信息与 CSR 仓 LICENSE 核对）。

本目录只作**只读参考资料**，不并入产品代码，不随包分发。

## 内容

| 文件 | 原始出处 | 说明 |
|---|---|---|
| `无限视频生成提示词模板V1.md` | `github.com/JGRFW/comfyui-AICG3D/blob/main/无限视频生成提示词模板V1.MD` | H3 无限分段提示词编译规范：分段秒数预算、`<d>` 台词锁、说话人锁定、禁止写进正文的元指令、输出前 13 项自查 |
| `H3模型LoRA搭配设置.md` | `www.aigcsi.cn/h3-model-lora-guide.html` | 底座分级（蒸馏/base/SFT）、加速 LoRA 互斥、FL2VA/REF2VA 分区、步数契约、场景搭配、现有工作流自查清单 |
| `H3提示词库-226条.json` | `www.aigcsi.cn/h3-cinematic-prompts.html` 内嵌 `promptData` | 226 条 H3 文生/图生/视频编辑提示词，含分类、作者与原帖链接 |
| `Skills技能库-301条.json` | `www.aigcsi.cn/skills.html` 内嵌 `skillData` | 301 条提示词技能（285 条为 T8 创意 DNA 库），含调用语与用法文本 |
| `ComfyUI故障处理手册-98条.md` | `www.aigcsi.cn/comfyui-fix.html` | 98 条实际排错记录（14 类），现象→原因→处理→验证；命令里的 Windows 路径需按本机替换 |
| `workflows/` | GitHub `JGRFW` 两个插件仓 | 原包 7 件工作流（只作参考留存）。CSR 四件（原厂 UI/API 成对，实测配置画布件/`-api` 成对）已按用户 1208 指令放入生产真源 `2_视频/H3视频/7_测试/`，见试跑记录 |

抓取日期：2026-12-07。原站“工作流舱”页有打赏解锁闸；工作流 JSON 本体在 GitHub 公开仓，不受该闸限制。

## 使用边界

- 提示词与技能文本：站点声明“可自由修改、二次创作”，但版权归原作者；引用时保留作者 / 原帖链接。
- `H3模型LoRA搭配设置` 是**个人经验整理**，不是官方参数；正式出片前保留一条官方 base 基线做对照。
- 故障手册面向 Windows 桌面版 ComfyUI，命令与路径不能直接照搬到本仓引擎。
- 不要拷 `comfyui-AICG3D` 代码进产品主程序（GPL-3.0 传染性）；需要时以独立插件形式装在引擎里。

## 与本仓产线的对应

- 提示词模板 ↔ 我们的 H3 提示词写作与分镜表口径，可作对照规范，不替代现有装配链。
- LoRA 搭配页 ↔ 我们在役 H3 LoRA 栈（`单镜.json` / `一镜到底-分段.json` 的 TaoMate、Pika、DMAD 等），可作“双蒸馏叠加 / 分区错配 / 步数不匹配”自查清单。
- 98 条故障 ↔ 引擎排错备用索引，与本仓 `插件链故障台账.md` 互补。
