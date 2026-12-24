/**
 * 用户批准的有原文道劫改编单集最佳时长(秒);通用制作仍为180秒。
 * 成片时点的时长门按弱限制处理(2026-12-25 用户裁定「只是一个弱限制,不是强限制,就是最佳时长」):
 * 应用内自动成片入队前的门、命令行成片门与命令行机读预检的时长帽,超过只提醒,不拦制作。
 * 剧本与分镜表生成阶段的写作预算检查(分镜表机读门的时长帽、保存前的确定性审核)仍按上限拒写
 * (2026-10-28 裁定硬约束)。
 */
export const DAOJIE_STRICT_DURATION_SECONDS = 195;

/** W0 剧本检查门·通用(非 strict)模式单集时长帽(10-29 script-rootcure-clearance
 *  design §1.2 E3)。回指分镜表手册「单集总时长 ≤3 分钟」通用档(与
 *  storyboard-table.ts buildStoryboardTableMessages 通用档文案「≤3 分钟」同源);
 *  strict 档仍用上方 195。 */
export const GENERIC_DURATION_SECONDS = 180;
