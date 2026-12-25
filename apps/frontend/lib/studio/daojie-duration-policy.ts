/**
 * 用户批准的有原文道劫改编单集最佳时长(秒);通用制作仍为180秒。
 * 按 2026-12-25 用户裁定「只是一个弱限制,不是强限制,就是最佳时长」,道劫章在成片与写作两个
 * 时点超过它都只提醒、不拦:成片时点(应用内自动成片入队前的门、命令行成片门、命令行机读预检的
 * 时长帽);写作时点(剧本与分镜表写回前的确定性审核、分镜表机读门的时长帽)。给模型的写作
 * 指引(提示词与道劫手册里的「单集上限 195 秒」)仍照旧,模型按最佳时长去写,写超了不再丢稿。
 */
export const DAOJIE_STRICT_DURATION_SECONDS = 195;

/** W0 剧本检查门·通用(非 strict)模式单集时长帽(10-29 script-rootcure-clearance
 *  design §1.2 E3)。回指分镜表手册「单集总时长 ≤3 分钟」通用档(与
 *  storyboard-table.ts buildStoryboardTableMessages 通用档文案「≤3 分钟」同源);
 *  strict 档仍用上方 195。 */
export const GENERIC_DURATION_SECONDS = 180;
